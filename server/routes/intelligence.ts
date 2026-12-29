import express from 'express';
import { z } from 'zod';
import {
  ContextCache,
  defaultContextCache,
  isValidCacheScope,
  type CacheScope,
} from '../contextCache.js';
import {
  computeDynamicScalingPlan,
  recommendQuantization,
} from '../modelVerification.js';
import {
  decomposeTask,
  enforceStructuredOutput,
  verifyGroundedClaims,
} from '../structuredOutput.js';

// ---------------------------------------------------------------------------
// Intelligence Suite HTTP Routes
// Covers U1-0012, U1-0022, U1-0215, U1-0216, U1-0302..U1-0310, U1-0599..U1-0603
// ---------------------------------------------------------------------------

function formatZodError(error: z.ZodError): string {
  return error.issues
    .map((issue) => (issue.path.length > 0 ? `${issue.path.join('.')}: ${issue.message}` : issue.message))
    .join('; ');
}

const RecommendQuantizationSchema = z.object({
  availableRamBytes: z.number().finite().positive(),
  parameterBillions: z.number().finite().positive(),
  difficulty: z.enum(['low', 'medium', 'high', 'critical']).optional(),
  latencyBudgetMs: z.number().finite().positive().optional(),
});

const CacheStatsQuerySchema = z.object({
  scope: z
    .string()
    .trim()
    .min(1)
    .refine(isValidCacheScope, {
      message: 'Scope must be "global" or "project:<id>".',
    })
    .optional(),
});

const PrimitiveFieldTypeSchema = z.enum([
  'string',
  'number',
  'boolean',
  'array',
  'object',
  'string?',
  'number?',
  'boolean?',
  'array?',
  'object?',
]);

const DetailedFieldDescriptorSchema = z.object({
  type: z.enum(['string', 'number', 'boolean', 'array', 'object']),
  required: z.boolean().optional(),
  min: z.number().finite().optional(),
  max: z.number().finite().optional(),
  enum: z.array(z.string()).min(1).optional(),
  items: z.enum(['string', 'number', 'boolean', 'object']).optional(),
});

const FieldDescriptorSchema = z.union([PrimitiveFieldTypeSchema, DetailedFieldDescriptorSchema]);

const PRESET_SCHEMAS = {
  task_plan: z.object({
    goal: z.string().min(1),
    steps: z.array(
      z.object({
        id: z.string().min(1),
        title: z.string().min(1),
        dependsOn: z.array(z.string()).optional(),
      }),
    ),
  }),
  claim_list: z.object({
    claims: z.array(
      z.object({
        text: z.string().min(1),
        sourceIds: z.array(z.string()),
      }),
    ),
  }),
  quantization: z.object({
    quantization: z.enum(['FP16', 'Q8_0', 'Q5_K_M', 'Q4_K_M', 'too_large']),
    estimatedBytes: z.number().finite().nonnegative(),
    fits: z.boolean(),
  }),
  key_value: z.record(z.string(), z.unknown()),
} as const;

type PresetName = keyof typeof PRESET_SCHEMAS;

const ValidateOutputRequestSchema = z
  .object({
    rawText: z.string(),
    preset: z.enum(['task_plan', 'claim_list', 'quantization', 'key_value']).optional(),
    schema: z
      .object({
        fields: z.record(z.string().min(1), FieldDescriptorSchema),
        strict: z.boolean().optional(),
      })
      .optional(),
  })
  .refine((data) => data.preset !== undefined || data.schema !== undefined, {
    message: 'Either "preset" or "schema" must be provided.',
  });

function buildFieldSchema(descriptor: z.infer<typeof FieldDescriptorSchema>): z.ZodTypeAny {
  if (typeof descriptor === 'string') {
    const optional = descriptor.endsWith('?');
    const baseType = optional ? descriptor.slice(0, -1) : descriptor;
    let field: z.ZodTypeAny;
    switch (baseType) {
      case 'string':
        field = z.string();
        break;
      case 'number':
        field = z.number().finite();
        break;
      case 'boolean':
        field = z.boolean();
        break;
      case 'array':
        field = z.array(z.unknown());
        break;
      case 'object':
      default:
        field = z.record(z.string(), z.unknown());
        break;
    }
    return optional ? field.optional() : field;
  }

  let field: z.ZodTypeAny;
  switch (descriptor.type) {
    case 'string': {
      if (descriptor.enum && descriptor.enum.length > 0) {
        field = z.enum(descriptor.enum as [string, ...string[]]);
      } else {
        let s = z.string();
        if (descriptor.min !== undefined) s = s.min(descriptor.min);
        if (descriptor.max !== undefined) s = s.max(descriptor.max);
        field = s;
      }
      break;
    }
    case 'number': {
      let n = z.number().finite();
      if (descriptor.min !== undefined) n = n.min(descriptor.min);
      if (descriptor.max !== undefined) n = n.max(descriptor.max);
      field = n;
      break;
    }
    case 'boolean':
      field = z.boolean();
      break;
    case 'array': {
      let itemSchema: z.ZodTypeAny = z.unknown();
      if (descriptor.items === 'string') itemSchema = z.string();
      else if (descriptor.items === 'number') itemSchema = z.number().finite();
      else if (descriptor.items === 'boolean') itemSchema = z.boolean();
      else if (descriptor.items === 'object') itemSchema = z.record(z.string(), z.unknown());
      let arr = z.array(itemSchema);
      if (descriptor.min !== undefined) arr = arr.min(descriptor.min);
      if (descriptor.max !== undefined) arr = arr.max(descriptor.max);
      field = arr;
      break;
    }
    case 'object':
    default:
      field = z.record(z.string(), z.unknown());
      break;
  }

  return descriptor.required === false ? field.optional() : field;
}

function resolveValidationSchema(
  input: z.infer<typeof ValidateOutputRequestSchema>,
): z.ZodType<unknown> {
  if (input.preset) {
    return PRESET_SCHEMAS[input.preset as PresetName];
  }
  const shape: Record<string, z.ZodTypeAny> = {};
  for (const [key, descriptor] of Object.entries(input.schema!.fields)) {
    shape[key] = buildFieldSchema(descriptor);
  }
  const baseObj = z.object(shape);
  return input.schema!.strict ? baseObj.strict() : baseObj;
}

const ClaimStanceSchema = z.enum(['affirm', 'negate', 'supports', 'contradicts', 'neutral']);

const VerifyClaimsRequestSchema = z.object({
  claims: z
    .array(
      z.object({
        id: z.string().trim().min(1).max(120).optional(),
        text: z.string().trim().min(1).max(4000),
        sourceIds: z.array(z.string().trim().min(1).max(200)).max(50).optional(),
        stance: ClaimStanceSchema.optional(),
        expectedValue: z.union([z.string(), z.number().finite()]).optional(),
      }),
    )
    .max(500),
  sources: z
    .array(
      z.object({
        id: z.string().trim().min(1).max(200),
        url: z.string().trim().min(1).max(2000),
        title: z.string().trim().min(1).max(500),
        excerpt: z.string().max(10_000),
        retrievedAt: z.union([z.string().min(1), z.number().finite()]),
        stance: ClaimStanceSchema.optional(),
      }),
    )
    .max(500),
  maxAgeDays: z.number().finite().positive().max(36_500).optional(),
  now: z.union([z.string().min(1), z.number().finite()]).optional(),
});

const DecomposeRequestSchema = z.object({
  goal: z.string().trim().min(1, 'Goal is required.').max(10_000),
});

export function createIntelligenceRoutes(
  cache: ContextCache = defaultContextCache,
): express.Router {
  const router = express.Router();

  router.post('/api/intelligence/recommend-quantization', (req, res) => {
    const parsed = RecommendQuantizationSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: formatZodError(parsed.error),
        issues: parsed.error.issues,
      });
      return;
    }

    const { availableRamBytes, parameterBillions, difficulty, latencyBudgetMs } = parsed.data;
    const recommendation = recommendQuantization(availableRamBytes, parameterBillions);
    const scalingPlan =
      difficulty !== undefined || latencyBudgetMs !== undefined
        ? computeDynamicScalingPlan(
            difficulty ?? 'medium',
            availableRamBytes,
            latencyBudgetMs ?? 10_000,
          )
        : undefined;

    res.json({
      ...recommendation,
      ...(scalingPlan ? { scalingPlan } : {}),
    });
  });

  router.get('/api/intelligence/cache/stats', (req, res) => {
    const parsed = CacheStatsQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({
        error: formatZodError(parsed.error),
        issues: parsed.error.issues,
      });
      return;
    }

    const stats = cache.stats(parsed.data.scope as CacheScope | undefined);
    res.json(stats);
  });

  router.post('/api/intelligence/validate-output', (req, res) => {
    const parsed = ValidateOutputRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: formatZodError(parsed.error),
        issues: parsed.error.issues,
      });
      return;
    }

    const schema = resolveValidationSchema(parsed.data);
    const result = enforceStructuredOutput(parsed.data.rawText, schema);
    res.json(result);
  });

  router.post('/api/intelligence/verify-claims', (req, res) => {
    const parsed = VerifyClaimsRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: formatZodError(parsed.error),
        issues: parsed.error.issues,
      });
      return;
    }

    const report = verifyGroundedClaims(parsed.data.claims, parsed.data.sources, {
      maxAgeDays: parsed.data.maxAgeDays,
      now: parsed.data.now,
    });
    res.json(report);
  });

  router.post('/api/intelligence/decompose', (req, res) => {
    const parsed = DecomposeRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: formatZodError(parsed.error),
        issues: parsed.error.issues,
      });
      return;
    }

    res.json(decomposeTask(parsed.data.goal));
  });

  return router;
}

export const intelligenceRoutes = createIntelligenceRoutes();
