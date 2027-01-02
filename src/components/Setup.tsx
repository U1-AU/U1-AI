import { useCallback, useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowRight,
  Box,
  Check,
  Cloud,
  Cpu,
  HardDrive,
  Laptop,
  Mic,
  Server,
  TriangleAlert,
} from "lucide-react";
import type {
  AppSettings,
  CatalogModel,
  SetupReport,
} from "../../shared/types";
import { api } from "../lib/api";
import { useReducedMotionPreference } from "../lib/theme";
import { ProgressBar } from "./ProgressBar";
import { modelTags, tagsOfCatalog } from "../../shared/modelTags";
import { PACE_WORDS, paceOn } from "../../shared/recommended";
import { Tags } from "./ModelTags";
import { WhatItIsLike } from "./WhatItIsLike";
import { U1Logo } from "./U1Logo";
import { BrandIcon } from "./BrandIcon";

const CLOUD = "cloud";
/** Free storage to keep after a download */
const SPARE_GB = 5;
/** When each part of the welcome appears, in seconds */
const SCAN_START = 0.45;
const SCAN_STEP = 0.13;
const FINDINGS = 5;
const MODELS_AT = SCAN_START + FINDINGS * SCAN_STEP + 0.15;

interface Props {
  verifyInstalled: boolean;
  /** `model` is one to use or, if `download` is set, one to get first. Without a model, the person skipped. */
  onFinish: (choice: {
    settings: Partial<AppSettings>;
    download?: string;
    cloud?: boolean;
  }) => Promise<void>;
}

/** Fades and lifts into place after `delay`, or simply shows when motion is reduced. */
function Reveal({
  delay,
  className,
  children,
  as = "div",
}: {
  delay: number;
  className?: string;
  children: React.ReactNode;
  as?: "div" | "section" | "footer" | "header";
}) {
  const reduce = useReducedMotionPreference();
  const Tag = motion[as];
  return (
    <Tag
      className={className}
      initial={reduce ? false : { opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay, duration: 0.45, ease: [0.2, 0.8, 0.2, 1] }}
    >
      {children}
    </Tag>
  );
}

/** One thing U1 found on this computer, appearing in turn like a scan. */
function Finding({
  icon: Icon,
  title,
  warn,
  order,
  children,
}: {
  icon: typeof Cpu;
  title: string;
  warn?: boolean;
  order: number;
  children: React.ReactNode;
}) {
  const reduce = useReducedMotionPreference();
  const delay = SCAN_START + order * SCAN_STEP;
  return (
    <motion.li
      className="welcome-chip"
      data-warn={warn || undefined}
      initial={reduce ? false : { opacity: 0, y: 8, scale: 0.96 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ delay, duration: 0.35, ease: [0.2, 0.8, 0.2, 1] }}
    >
      <span className="welcome-chip-icon" aria-hidden="true">
        <Icon />
      </span>
      <span className="welcome-chip-text">
        <b title={title}>{title}</b>
        <small>{children}</small>
      </span>
      <motion.span
        className="welcome-chip-state"
        initial={reduce ? false : { opacity: 0, scale: 0.4 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{
          delay: delay + 0.22,
          type: "spring",
          stiffness: 420,
          damping: 18,
        }}
      >
        {warn ? (
          <TriangleAlert role="img" aria-label="Needs attention" />
        ) : (
          <Check role="img" aria-label="Good" />
        )}
      </motion.span>
    </motion.li>
  );
}

/** The mark in its spectrum tile. It turns slowly while U1 looks. */
function Mark({ looking }: { looking?: boolean }) {
  const reduce = useReducedMotionPreference();
  return (
    <motion.div
      className="welcome-mark"
      data-looking={looking || undefined}
      initial={reduce ? false : { opacity: 0, scale: 0.6, rotate: -18 }}
      animate={{ opacity: 1, scale: 1, rotate: 0 }}
      transition={{ type: "spring", stiffness: 220, damping: 18 }}
      aria-hidden="true"
    >
      <span className="welcome-mark-glow" />
      <span className="welcome-mark-ring" />
      <span className="welcome-mark-tile">
        <U1Logo size={52} />
      </span>
    </motion.div>
  );
}

/** A model to pick: the company's logo, its name, how big it is and how quick it is here. */
function ModelCard({
  id,
  checked,
  best,
  badge,
  size,
  pace,
  tags,
  onPick,
  order,
}: {
  id: string;
  checked: boolean;
  best?: boolean;
  badge?: string;
  size: string;
  pace?: { label: string; about: string; kind: string };
  tags: React.ReactNode;
  onPick: () => void;
  order: number;
}) {
  const reduce = useReducedMotionPreference();
  return (
    <motion.label
      className="welcome-card"
      data-checked={checked || undefined}
      data-best={best || undefined}
      initial={reduce ? false : { opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{
        delay: MODELS_AT + 0.12 + order * 0.08,
        duration: 0.4,
        ease: [0.2, 0.8, 0.2, 1],
      }}
    >
      <input type="radio" name="model" checked={checked} onChange={onPick} />
      <span className="welcome-card-head">
        <span className="brand-tile">
          <BrandIcon
            of={id}
            size={20}
            fallback={<Box className="welcome-brand-fallback" />}
          />
        </span>
        <span className="welcome-card-name">
          <b title={id}>{id}</b>
          {badge && <em data-best={best || undefined}>{badge}</em>}
        </span>
        <span className="welcome-card-tick" aria-hidden="true">
          <Check />
        </span>
      </span>
      <span className="welcome-card-meta">
        <span>{size}</span>
        {pace && (
          <span data-pace={pace.kind} title={pace.about}>
            {pace.label}
          </span>
        )}
      </span>
      {tags}
    </motion.label>
  );
}

/** The first start: U1 looks at the computer, sets itself up for it, and suggests a model. */
export function Setup({ onFinish, verifyInstalled }: Props) {
  const [report, setReport] = useState<SetupReport | null>(null);
  const [choice, setChoice] = useState("");
  const [daily, setDaily] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const reduce = useReducedMotionPreference();

  const look = useCallback(async () => {
    try {
      const found = await api.getSetup();
      setReport(found);
      setError("");
      setChoice((now) => {
        if (
          now &&
          (now === CLOUD ||
            found.installed.includes(now) ||
            now === found.best.id ||
            now === found.quicker?.id)
        )
          return now;
        const roomy = found.computer.freeGb >= found.best.sizeGb + SPARE_GB;
        return found.installed.includes(found.best.id)
          ? found.best.id
          : (found.installed[0] ??
              (roomy || !found.quicker ? found.best.id : found.quicker.id));
      });
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    }
  }, []);
  useEffect(() => void look(), [look]);
  // Notice by itself when Ollama has been installed or opened.
  const waiting = report !== null && report.ollama !== "running";
  useEffect(() => {
    if (!waiting) return;
    const timer = window.setInterval(() => void look(), 3000);
    return () => window.clearInterval(timer);
  }, [waiting, look]);

  const finish = async (skip: boolean) => {
    setBusy(true);
    setError("");
    const local = !skip && choice !== CLOUD;
    try {
      const installed = local && report?.installed.includes(choice);
      if (installed && verifyInstalled) await api.probeSetupModel(choice);
      await onFinish({
        settings: { setupDone: true, dailyChecks: daily && !skip, ...(report && { maxParallelTurns: report.parallel }), ...(installed && { defaultModel: choice }) },
        download: local && !installed ? choice : undefined,
        cloud: !skip && choice === CLOUD,
      });
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
      setBusy(false);
    }
  };
  const openOllama = () =>
    void api.openOllama().catch((failure: Error) => setError(failure.message));

  if (!report) {
    return (
      <div
        className="welcome"
        role="dialog"
        aria-label="Set up U1"
        aria-busy={!error}
      >
        <div className="welcome-field" aria-hidden="true">
          <i />
          <i />
          <i />
        </div>
        <div className="welcome-looking">
          <Mark looking />
          <h1>Looking at this computer</h1>
          {error ? (
            <>
              <p role="alert">{error}</p>
              <div className="welcome-actions">
                <button type="button" className="btn quiet" disabled={busy} onClick={() => {setError("");void look();}}>Try again</button>
                <button type="button" className="btn primary" disabled={busy} onClick={() => void finish(true)}>Continue without a model</button>
              </div>
              <p className="welcome-hint">You can still explore U1 and finish model setup later.</p>
            </>
          ) : (
            <ProgressBar label="Looking at this computer" />
          )}
        </div>
      </div>
    );
  }
  const { computer, ollama, installed, best, quicker } = report;
  const suggested = [best, quicker].filter((model) => model !== undefined);
  const picked = suggested.find((model) => model.id === choice);
  const downloads = Boolean(picked && !installed.includes(picked.id));
  const tooFull = downloads && computer.freeGb < picked!.sizeGb + SPARE_GB;
  const blocked = choice !== CLOUD && (ollama !== "running" || tooFull);
  const others = installed
    .filter((name) => !suggested.some((model) => model.id === name))
    .slice(0, 3);
  const paceOf = (model: CatalogModel) => {
    const kind = paceOn(model, computer);
    return { ...PACE_WORDS[kind], kind };
  };
  const hint = blocked
    ? ollama === "missing"
      ? "Install and open Ollama first. U1 needs it to run a model on this computer."
      : ollama === "stopped"
        ? "Open Ollama first. U1 needs it to run a model on this computer."
        : `Free up some storage, or pick a smaller model. ${picked!.id} needs ${picked!.sizeGb} GB and some room to spare.`
    : choice === CLOUD
      ? "Next, review OpenRouter in Models. No connection or paid access is enabled automatically."
      : downloads
        ? `U1 downloads ${picked!.sizeGb} GB first.`
        : "It is already on this computer, so you can start now.";

  return (
    <div className="welcome custom-scroll" role="dialog" aria-label="Set up U1">
      <div className="welcome-field" aria-hidden="true">
        <i />
        <i />
        <i />
      </div>
      <div className="welcome-page">
        <header className="welcome-hero">
          <Mark />
          <motion.h1
            initial={reduce ? false : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{
              delay: 0.12,
              duration: 0.5,
              ease: [0.2, 0.8, 0.2, 1],
            }}
          >
            Welcome to <span className="welcome-spectrum">U1</span>
          </motion.h1>
          <motion.p
            initial={reduce ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.24, duration: 0.5 }}
          >
            U1 looked at this computer and set itself up for it. Pick a model
            and you are ready.
          </motion.p>
        </header>

        <Reveal
          as="section"
          className="welcome-section welcome-scan"
          delay={SCAN_START - 0.1}
        >
          <h2 id="welcome-found">What U1 found</h2>
          <ul aria-labelledby="welcome-found">
            <Finding icon={Laptop} title={computer.name} order={0}>
              {computer.chip}, {computer.memoryGb} GB of memory
            </Finding>
            <Finding
              icon={Cpu}
              title={
                computer.fast ? "Uses its graphics chip" : "Uses its processor"
              }
              order={1}
            >
              {computer.fast
                ? "Larger models answer quickly here."
                : "U1 suggests models that stay quick without a graphics chip."}
            </Finding>
            <Finding
              icon={HardDrive}
              title={`${computer.freeGb} GB free`}
              warn={tooFull}
              order={2}
            >
              {tooFull
                ? `${picked!.id} needs ${picked!.sizeGb} GB, and some room to spare.`
                : "Enough for the model you picked."}
            </Finding>
            <Finding
              icon={Server}
              title={
                {
                  running: "Ollama is running",
                  stopped: "Ollama is not open",
                  missing: "Ollama is not installed",
                }[ollama]
              }
              warn={ollama !== "running"}
              order={3}
            >
              {ollama === "running" && "It runs the models on this computer."}
              {ollama === "stopped" &&
                (report.canOpenOllama ? (
                  <button type="button" className="link" onClick={openOllama}>
                    Open Ollama
                  </button>
                ) : (
                  <>
                    Run <code>ollama serve</code> in a terminal. U1 will notice.
                  </>
                ))}
              {ollama === "missing" && (
                <>
                  <a
                    className="link"
                    href="https://ollama.com/download"
                    target="_blank"
                    rel="noreferrer"
                  >
                    Download the free Ollama app
                  </a>{" "}
                  and open it. U1 will notice.
                </>
              )}
            </Finding>
            <Finding
              icon={Mic}
              title={
                report.voice
                  ? "Voice chat is ready"
                  : "Answers can be read aloud"
              }
              order={4}
            >
              {report.voice
                ? "Your speech stays on this computer."
                : "To talk to U1, add whisper-cli and ffmpeg later."}
            </Finding>
          </ul>
          {waiting && (
            <p className="welcome-waiting" role="status">
              <span className="welcome-pulse" aria-hidden="true" />
              Waiting for Ollama. This page updates by itself.
            </p>
          )}
        </Reveal>

        <Reveal
          as="section"
          className="welcome-section welcome-models"
          delay={MODELS_AT}
        >
          <h2 id="welcome-pick">Pick a model to start with</h2>
          <div role="radiogroup" aria-labelledby="welcome-pick">
            <div className="welcome-cards">
              {suggested.map((model, index) => (
                <ModelCard
                  key={model.id}
                  id={model.id}
                  order={index}
                  checked={choice === model.id}
                  best={model === best}
                  badge={model === best ? "Best fit" : "Answers sooner"}
                  size={
                    installed.includes(model.id)
                      ? "Already on this computer"
                      : `${model.sizeGb} GB download`
                  }
                  pace={paceOf(model)}
                  tags={<Tags tags={tagsOfCatalog(model)} max={3} />}
                  onPick={() => setChoice(model.id)}
                />
              ))}
              {others.map((name, index) => (
                <ModelCard
                  key={name}
                  id={name}
                  order={suggested.length + index}
                  checked={choice === name}
                  size="Already on this computer"
                  pace={{
                    label: "Ready now",
                    about: "It is already downloaded.",
                    kind: "ready",
                  }}
                  tags={<Tags tags={modelTags({ name })} max={3} />}
                  onPick={() => setChoice(name)}
                />
              ))}
            </div>

            <AnimatePresence initial={false} mode="wait">
              {picked && (
                <motion.div
                  key={picked.id}
                  className="welcome-about"
                  initial={reduce ? false : { opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: "auto" }}
                  exit={reduce ? { opacity: 0 } : { opacity: 0, height: 0 }}
                  transition={{
                    duration: reduce ? 0 : 0.3,
                    ease: [0.2, 0.8, 0.2, 1],
                  }}
                >
                  <div className="welcome-about-inner">
                    <b>What {picked.id} is like</b>
                    <WhatItIsLike model={picked.id} />
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            <div className="welcome-or" aria-hidden="true">
              <span>Or use a model in the cloud</span>
            </div>

            <label
              className="welcome-cloud"
              data-checked={choice === CLOUD || undefined}
            >
              <input
                type="radio"
                name="model"
                checked={choice === CLOUD}
                onChange={() => setChoice(CLOUD)}
              />
              <span className="welcome-cloud-logos" aria-hidden="true">
                <span className="brand-tile">
                  <BrandIcon
                    of="openrouter"
                    size={18}
                    fallback={<Cloud className="welcome-brand-fallback" />}
                  />
                </span>
              </span>
              <span className="welcome-cloud-text">
                <b>OpenRouter — optional free models</b>
                <small>
                  Authorise your own account and choose individual free models.
                  Online access is optional; messages leave this computer only
                  when you use an enabled cloud model. Paid access is separate.
                </small>
              </span>
              <span className="welcome-card-tick" aria-hidden="true">
                <Check />
              </span>
            </label>
          </div>
        </Reveal>

        <Reveal className="welcome-daily-wrap" delay={MODELS_AT + 0.3}>
          <label className="welcome-daily">
            <input
              type="checkbox"
              role="switch"
              checked={daily}
              onChange={(event) => setDaily(event.target.checked)}
            />
            <span className="welcome-switch" aria-hidden="true" />
            <span>
              Check for updates and security problems once a day
              <small>
                U1 tells you what it found and changes nothing until you say
                yes.
              </small>
            </span>
          </label>
        </Reveal>
      </div>

      <Reveal as="footer" className="welcome-footer" delay={MODELS_AT + 0.4}>
        <div className="welcome-footer-inner">
          {error ? (
            <p role="alert" className="welcome-error">
              {error}
            </p>
          ) : (
            <p
              className="welcome-hint"
              data-blocked={blocked || undefined}
              aria-live="polite"
            >
              {blocked && <TriangleAlert aria-hidden="true" />}
              {hint}
            </p>
          )}
          <div className="welcome-actions">
            <button
              type="button"
              className="btn quiet welcome-skip"
              disabled={busy}
              onClick={() => void finish(true)}
            >
              Skip for now
            </button>
            <button
              type="button"
              className="btn primary welcome-go"
              disabled={busy || blocked}
              onClick={() => void finish(false)}
            >
              {choice === CLOUD
                ? "Continue to OpenRouter"
                : downloads
                  ? `Download ${choice} and start`
                  : verifyInstalled
                    ? busy
                      ? "Checking the model…"
                      : "Check and start"
                    : "Start"}
              <ArrowRight aria-hidden="true" />
            </button>
          </div>
        </div>
      </Reveal>
    </div>
  );
}
