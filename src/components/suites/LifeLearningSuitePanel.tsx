import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  ChefHat,
  GitBranch,
  HeartPulse,
  Plus,
  RefreshCw,
  ShieldAlert,
  Trash2,
} from 'lucide-react';

type LifeLogCategory =
  | 'health_record'
  | 'medication'
  | 'appointment'
  | 'baby_log'
  | 'pregnancy'
  | 'fitness'
  | 'wellbeing'
  | 'family';

interface CrisisResource {
  name: string;
  contact: string;
  availability: string;
  description: string;
  url?: string;
  emergency?: boolean;
}

interface CrisisSupportResult {
  detected: boolean;
  severity: 'none' | 'moderate' | 'high' | 'critical';
  categories: string[];
  region: string;
  requestedRegion: string;
  resources: CrisisResource[];
  isInformationalReferralOnly: true;
  disclaimer: string;
  supportMessage: string | null;
}

interface LifeLogEntry {
  id: string;
  profileId: string;
  category: LifeLogCategory;
  title: string;
  notes: string;
  metrics?: Record<string, number | string>;
  recordedAt: string;
  localOnly: true;
  disclaimer: string;
  crisisSupport?: CrisisSupportResult;
}

interface Flashcard {
  id: string;
  deck: string;
  front: string;
  back: string;
  repetitions: number;
  intervalDays: number;
  easeFactor: number;
  nextReviewAt: number;
}

interface EditableIngredient {
  key: string;
  name: string;
  amount: string;
  unit: string;
  allergens: string;
  calories: string;
  proteinG: string;
  carbsG: string;
  fatG: string;
}

interface ScaledRecipe {
  title: string;
  baseServings: number;
  targetServings: number;
  ingredients: Array<{ name: string; amount: number; unit: string }>;
  matchedAllergens: string[];
  perServingMacros: {
    calories: number;
    proteinG: number;
    carbsG: number;
    fatG: number;
  };
}

interface PersonNode {
  id: string;
  name: string;
  birthYear?: number;
  parentIds: string[];
}

const LIFE_CATEGORIES: Array<{ value: LifeLogCategory; label: string }> = [
  { value: 'wellbeing', label: 'Wellbeing' },
  { value: 'health_record', label: 'Health Record' },
  { value: 'medication', label: 'Medication' },
  { value: 'appointment', label: 'Appointment' },
  { value: 'fitness', label: 'Fitness' },
  { value: 'baby_log', label: 'Baby Log' },
  { value: 'pregnancy', label: 'Pregnancy' },
  { value: 'family', label: 'Family' },
];

const CRISIS_REGIONS = ['AU', 'US', 'UK', 'NZ', 'GLOBAL'] as const;

const SM2_QUALITY_RATINGS = [
  { quality: 0, label: '0 · Blackout' },
  { quality: 1, label: '1 · Wrong' },
  { quality: 2, label: '2 · Hard Lapse' },
  { quality: 3, label: '3 · Difficult' },
  { quality: 4, label: '4 · Good' },
  { quality: 5, label: '5 · Perfect' },
] as const;

const INITIAL_INGREDIENTS: EditableIngredient[] = [
  {
    key: 'ing-1',
    name: 'Rolled Oats',
    amount: '120',
    unit: 'g',
    allergens: 'gluten',
    calories: '456',
    proteinG: '16',
    carbsG: '79',
    fatG: '8',
  },
  {
    key: 'ing-2',
    name: 'Greek Yogurt',
    amount: '150',
    unit: 'g',
    allergens: 'dairy',
    calories: '145',
    proteinG: '15',
    carbsG: '6',
    fatG: '7',
  },
  {
    key: 'ing-3',
    name: 'Mixed Berries',
    amount: '100',
    unit: 'g',
    allergens: '',
    calories: '57',
    proteinG: '1',
    carbsG: '14',
    fatG: '0.3',
  },
];

function isSafeHttpsUrl(url?: string): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function LifeLearningSuitePanel() {
  // 1. Private Life & Wellness Journal state
  const [profileId, setProfileId] = useState('personal');
  const [category, setCategory] = useState<LifeLogCategory>('wellbeing');
  const [region, setRegion] = useState<string>('AU');
  const [entryTitle, setEntryTitle] = useState('');
  const [entryNotes, setEntryNotes] = useState('');
  const [entries, setEntries] = useState<LifeLogEntry[]>([]);
  const [activeCrisis, setActiveCrisis] = useState<CrisisSupportResult | null>(null);
  const [journalBusy, setJournalBusy] = useState(false);
  const [journalLoadBusy, setJournalLoadBusy] = useState(false);
  const [journalError, setJournalError] = useState('');

  // 2. SM-2 Spaced Repetition Flashcards state
  const [deck, setDeck] = useState('Core Concepts');
  const [cardFront, setCardFront] = useState('');
  const [cardBack, setCardBack] = useState('');
  const [cards, setCards] = useState<Flashcard[]>([]);
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});
  const [cardBusy, setCardBusy] = useState(false);
  const [reviewingCardId, setReviewingCardId] = useState<string | null>(null);
  const [cardError, setCardError] = useState('');

  // 3. Recipe Scaler state
  const [recipeTitle, setRecipeTitle] = useState('Oat & Berry Power Bowl');
  const [baseServings, setBaseServings] = useState('2');
  const [targetServings, setTargetServings] = useState('4');
  const [avoidAllergens, setAvoidAllergens] = useState('peanuts, dairy');
  const [ingredients, setIngredients] = useState<EditableIngredient[]>(INITIAL_INGREDIENTS);
  const [scaledRecipe, setScaledRecipe] = useState<ScaledRecipe | null>(null);
  const [recipeBusy, setRecipeBusy] = useState(false);
  const [recipeError, setRecipeError] = useState('');

  // 4. Family Tree / Genealogy state
  const [personName, setPersonName] = useState('');
  const [birthYear, setBirthYear] = useState('');
  const [parent1Id, setParent1Id] = useState('');
  const [parent2Id, setParent2Id] = useState('');
  const [people, setPeople] = useState<PersonNode[]>([]);
  const [selectedPersonId, setSelectedPersonId] = useState('');
  const [ancestors, setAncestors] = useState<PersonNode[] | null>(null);
  const [ancestorsForName, setAncestorsForName] = useState('');
  const [genealogyBusy, setGenealogyBusy] = useState(false);
  const [ancestorsBusy, setAncestorsBusy] = useState(false);
  const [genealogyError, setGenealogyError] = useState('');

  const loadEntries = async (targetProfile = profileId) => {
    const trimmed = targetProfile.trim();
    if (!trimmed) {
      setJournalError('Profile ID is required to load entries.');
      return;
    }
    setJournalLoadBusy(true);
    setJournalError('');
    try {
      const res = await fetch(`/api/life/entries?profileId=${encodeURIComponent(trimmed)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      const list = (data.entries ?? []) as LifeLogEntry[];
      setEntries(list);
      const flagged = [...list].reverse().find((item) => item.crisisSupport?.detected);
      if (flagged?.crisisSupport) {
        setActiveCrisis(flagged.crisisSupport);
      }
    } catch (err) {
      setJournalError(err instanceof Error ? err.message : String(err));
    } finally {
      setJournalLoadBusy(false);
    }
  };

  useEffect(() => {
    void loadEntries('personal');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const submitJournalEntry = async (e: FormEvent) => {
    e.preventDefault();
    if (!profileId.trim() || !entryTitle.trim()) {
      setJournalError('Profile ID and entry title are required.');
      return;
    }
    setJournalBusy(true);
    setJournalError('');
    try {
      const res = await fetch('/api/life/entries', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          profileId: profileId.trim(),
          category,
          title: entryTitle.trim(),
          notes: entryNotes.trim() || undefined,
          region,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      const created = data.entry as LifeLogEntry;
      setEntries((prev) => [created, ...prev]);
      if (created.crisisSupport?.detected) {
        setActiveCrisis(created.crisisSupport);
      }
      setEntryTitle('');
      setEntryNotes('');
    } catch (err) {
      setJournalError(err instanceof Error ? err.message : String(err));
    } finally {
      setJournalBusy(false);
    }
  };

  const createFlashcard = async (e: FormEvent) => {
    e.preventDefault();
    if (!deck.trim() || !cardFront.trim() || !cardBack.trim()) {
      setCardError('Deck, front prompt, and back answer are required.');
      return;
    }
    setCardBusy(true);
    setCardError('');
    try {
      const res = await fetch('/api/life/education/cards', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          deck: deck.trim(),
          front: cardFront.trim(),
          back: cardBack.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      const created = data.card as Flashcard;
      setCards((prev) => [created, ...prev]);
      setCardFront('');
      setCardBack('');
    } catch (err) {
      setCardError(err instanceof Error ? err.message : String(err));
    } finally {
      setCardBusy(false);
    }
  };

  const reviewFlashcard = async (cardId: string, quality: number) => {
    setReviewingCardId(cardId);
    setCardError('');
    try {
      const res = await fetch(`/api/life/education/cards/${encodeURIComponent(cardId)}/review`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ quality }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      const updated = data.card as Flashcard;
      setCards((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
    } catch (err) {
      setCardError(err instanceof Error ? err.message : String(err));
    } finally {
      setReviewingCardId(null);
    }
  };

  const updateIngredient = (key: string, field: keyof Omit<EditableIngredient, 'key'>, value: string) => {
    setIngredients((prev) => prev.map((ing) => (ing.key === key ? { ...ing, [field]: value } : ing)));
  };

  const addIngredientRow = () => {
    setIngredients((prev) => [
      ...prev,
      {
        key: `ing-${Date.now()}-${prev.length + 1}`,
        name: '',
        amount: '50',
        unit: 'g',
        allergens: '',
        calories: '0',
        proteinG: '0',
        carbsG: '0',
        fatG: '0',
      },
    ]);
  };

  const removeIngredientRow = (key: string) => {
    setIngredients((prev) => (prev.length > 1 ? prev.filter((ing) => ing.key !== key) : prev));
  };

  const scaleRecipe = async (e: FormEvent) => {
    e.preventDefault();
    const base = Number(baseServings);
    const target = Number(targetServings);
    if (!recipeTitle.trim() || !Number.isFinite(base) || base <= 0 || !Number.isFinite(target) || target <= 0) {
      setRecipeError('Provide a recipe title and positive base/target servings.');
      return;
    }

    const payloadIngredients = ingredients
      .map((ing) => ({
        name: ing.name.trim(),
        amount: Number(ing.amount),
        unit: ing.unit.trim(),
        allergens: ing.allergens
          .split(',')
          .map((a) => a.trim())
          .filter(Boolean),
        calories: ing.calories.trim() === '' ? undefined : Number(ing.calories),
        proteinG: ing.proteinG.trim() === '' ? undefined : Number(ing.proteinG),
        carbsG: ing.carbsG.trim() === '' ? undefined : Number(ing.carbsG),
        fatG: ing.fatG.trim() === '' ? undefined : Number(ing.fatG),
      }))
      .filter((ing) => ing.name.length > 0 && ing.unit.length > 0 && Number.isFinite(ing.amount) && ing.amount >= 0);

    if (payloadIngredients.length === 0) {
      setRecipeError('Add at least one valid ingredient with name, non-negative amount, and unit.');
      return;
    }

    setRecipeBusy(true);
    setRecipeError('');
    try {
      const res = await fetch('/api/life/recipes/scale', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: recipeTitle.trim(),
          baseServings: base,
          targetServings: target,
          ingredients: payloadIngredients,
          avoidAllergens: avoidAllergens
            .split(',')
            .map((a) => a.trim())
            .filter(Boolean),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setScaledRecipe(data as ScaledRecipe);
    } catch (err) {
      setRecipeError(err instanceof Error ? err.message : String(err));
    } finally {
      setRecipeBusy(false);
    }
  };

  const addPerson = async (e: FormEvent) => {
    e.preventDefault();
    if (!personName.trim()) {
      setGenealogyError('Person name is required.');
      return;
    }
    const parsedYear = birthYear.trim() ? Number(birthYear) : undefined;
    if (parsedYear !== undefined && (!Number.isInteger(parsedYear) || parsedYear < 1000 || parsedYear > 2100)) {
      setGenealogyError('Birth year must be an integer between 1000 and 2100.');
      return;
    }
    const parentIds = Array.from(new Set([parent1Id, parent2Id].filter(Boolean)));
    setGenealogyBusy(true);
    setGenealogyError('');
    try {
      const res = await fetch('/api/life/genealogy/people', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: personName.trim(),
          ...(parsedYear !== undefined ? { birthYear: parsedYear } : {}),
          ...(parentIds.length > 0 ? { parentIds } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      const created = data.person as PersonNode;
      setPeople((prev) => [...prev, created]);
      setSelectedPersonId(created.id);
      setPersonName('');
      setBirthYear('');
      setParent1Id('');
      setParent2Id('');
    } catch (err) {
      setGenealogyError(err instanceof Error ? err.message : String(err));
    } finally {
      setGenealogyBusy(false);
    }
  };

  const loadAncestors = async (personId: string) => {
    const id = personId.trim();
    if (!id) {
      setGenealogyError('Select or enter a person ID to inspect ancestors.');
      return;
    }
    setAncestorsBusy(true);
    setGenealogyError('');
    try {
      const res = await fetch(`/api/life/genealogy/people/${encodeURIComponent(id)}/ancestors`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      const match = people.find((p) => p.id === id);
      setAncestorsForName(match ? match.name : id);
      setAncestors((data.ancestors ?? []) as PersonNode[]);
    } catch (err) {
      setGenealogyError(err instanceof Error ? err.message : String(err));
      setAncestors(null);
    } finally {
      setAncestorsBusy(false);
    }
  };

  const peopleById = new Map(people.map((p) => [p.id, p]));

  return (
    <div className="mc-grid-2">
      {/* Card A: Private Life & Wellness Journal */}
      <article className="mc-card">
        <header className="mc-card-head">
          <div className="mc-card-title">
            <HeartPulse size={16} aria-hidden="true" />
            <h3>Private Life &amp; Wellness Journal</h3>
          </div>
          <span className="mc-badge" data-tone="accent">Local-Only</span>
        </header>

        <div className="mc-callout" data-tone="warn" role="note">
          <strong>Non-Diagnostic Local Wellness Disclaimer</strong>
          <span>
            Personal record keeping only — not medical advice, clinical diagnosis, or prescribing. Always consult a
            qualified healthcare professional.
          </span>
        </div>

        {activeCrisis && activeCrisis.detected && (
          <div className="mc-callout" data-tone="bad" role="alert">
            <div className="mc-item-head">
              <strong>
                <ShieldAlert size={14} aria-hidden="true" style={{ display: 'inline', verticalAlign: '-2px', marginRight: 6 }} />
                Crisis Support Resources ({activeCrisis.region})
              </strong>
              <span className="mc-badge" data-tone="bad">
                Severity: {activeCrisis.severity.toUpperCase()}
              </span>
            </div>
            {activeCrisis.supportMessage && <span>{activeCrisis.supportMessage}</span>}
            {activeCrisis.resources.length > 0 && (
              <ul className="mc-sublist">
                {activeCrisis.resources.map((r) => (
                  <li key={`${r.name}-${r.contact}`}>
                    <strong>{r.name}</strong>: <code className="mc-mono">{r.contact}</code> ({r.availability})
                    {r.emergency ? ' [Emergency]' : ''} — {r.description}
                    {isSafeHttpsUrl(r.url) && (
                      <>
                        {' '}
                        <a className="mc-link" href={r.url} target="_blank" rel="noreferrer">
                          Website
                        </a>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            )}
            <span className="mc-hint">{activeCrisis.disclaimer}</span>
          </div>
        )}

        <form className="mc-form" onSubmit={(e) => void submitJournalEntry(e)}>
          <div className="mc-row">
            <label className="mc-field mc-field-sm">
              <span className="mc-label">Profile ID</span>
              <input
                className="mc-input"
                value={profileId}
                onChange={(e) => setProfileId(e.target.value)}
                placeholder="personal"
              />
            </label>
            <label className="mc-field mc-field-sm">
              <span className="mc-label">Category</span>
              <select
                className="mc-select"
                value={category}
                onChange={(e) => setCategory(e.target.value as LifeLogCategory)}
              >
                {LIFE_CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="mc-field mc-field-sm">
              <span className="mc-label">Support Region</span>
              <select className="mc-select" value={region} onChange={(e) => setRegion(e.target.value)}>
                {CRISIS_REGIONS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="mc-field">
            <span className="mc-label">Entry Title</span>
            <input
              className="mc-input"
              value={entryTitle}
              onChange={(e) => setEntryTitle(e.target.value)}
              placeholder="e.g., Evening walk & mood check-in"
            />
          </label>

          <label className="mc-field">
            <span className="mc-label">Notes</span>
            <textarea
              className="mc-textarea"
              value={entryNotes}
              onChange={(e) => setEntryNotes(e.target.value)}
              placeholder="Private notes stored locally on this instance..."
            />
          </label>

          <div className="mc-actions">
            <button type="submit" className="mc-btn mc-btn-primary" disabled={journalBusy}>
              {journalBusy ? 'Saving…' : 'Save Local Entry'}
            </button>
            <button
              type="button"
              className="mc-btn"
              disabled={journalLoadBusy}
              onClick={() => void loadEntries(profileId)}
            >
              <RefreshCw size={13} aria-hidden="true" />
              {journalLoadBusy ? 'Loading…' : 'Load Profile Entries'}
            </button>
          </div>
        </form>

        {journalError && (
          <div className="mc-callout" data-tone="bad" role="alert">
            {journalError}
          </div>
        )}

        {entries.length === 0 ? (
          <div className="mc-empty">No entries recorded yet for profile &ldquo;{profileId || 'personal'}&rdquo;.</div>
        ) : (
          <ul className="mc-list">
            {entries.slice(0, 6).map((entry) => (
              <li key={entry.id} className="mc-item">
                <div className="mc-item-head">
                  <div className="mc-item-title">
                    <span>{entry.title}</span>
                    <span className="mc-badge">{entry.category.replace('_', ' ')}</span>
                    {entry.crisisSupport?.detected && (
                      <span className="mc-badge" data-tone="bad">
                        <AlertTriangle size={11} aria-hidden="true" />
                        Support Flagged
                      </span>
                    )}
                  </div>
                  <span className="mc-hint">{new Date(entry.recordedAt).toLocaleString()}</span>
                </div>
                {entry.notes && <p className="mc-card-desc">{entry.notes}</p>}
              </li>
            ))}
          </ul>
        )}
      </article>

      {/* Card B: SM-2 Spaced Repetition Flashcards */}
      <article className="mc-card">
        <header className="mc-card-head">
          <div className="mc-card-title">
            <BookOpen size={16} aria-hidden="true" />
            <h3>SM-2 Spaced Repetition Flashcards</h3>
          </div>
          <span className="mc-badge">{cards.length} card{cards.length === 1 ? '' : 's'}</span>
        </header>
        <p className="mc-card-desc">
          Create study flashcards and rate recall quality (0–5) to compute updated SM-2 intervals, ease factors, and
          next due dates.
        </p>

        <form className="mc-form" onSubmit={(e) => void createFlashcard(e)}>
          <label className="mc-field">
            <span className="mc-label">Deck</span>
            <input
              className="mc-input"
              value={deck}
              onChange={(e) => setDeck(e.target.value)}
              placeholder="Core Concepts"
            />
          </label>
          <label className="mc-field">
            <span className="mc-label">Front (Question / Cue)</span>
            <input
              className="mc-input"
              value={cardFront}
              onChange={(e) => setCardFront(e.target.value)}
              placeholder="What does the SM-2 ease factor represent?"
            />
          </label>
          <label className="mc-field">
            <span className="mc-label">Back (Answer)</span>
            <textarea
              className="mc-textarea"
              value={cardBack}
              onChange={(e) => setCardBack(e.target.value)}
              placeholder="A multiplier (min 1.3) adjusting the review interval based on recall quality."
            />
          </label>
          <div className="mc-actions">
            <button type="submit" className="mc-btn mc-btn-primary" disabled={cardBusy}>
              <Plus size={14} aria-hidden="true" />
              {cardBusy ? 'Creating…' : 'Add Flashcard'}
            </button>
          </div>
        </form>

        {cardError && (
          <div className="mc-callout" data-tone="bad" role="alert">
            {cardError}
          </div>
        )}

        {cards.length === 0 ? (
          <div className="mc-empty">Add a flashcard above to start reviewing with SM-2 scheduling.</div>
        ) : (
          <ul className="mc-list">
            {cards.map((card) => {
              const revealed = Boolean(revealedIds[card.id]);
              const isReviewing = reviewingCardId === card.id;
              return (
                <li key={card.id} className="mc-item">
                  <div className="mc-item-head">
                    <div className="mc-item-title">
                      <span className="mc-badge" data-tone="accent">{card.deck}</span>
                      <span>{card.front}</span>
                    </div>
                    <button
                      type="button"
                      className="mc-btn mc-btn-sm"
                      onClick={() =>
                        setRevealedIds((prev) => ({
                          ...prev,
                          [card.id]: !prev[card.id],
                        }))
                      }
                    >
                      {revealed ? 'Hide Answer' : 'Show Answer'}
                    </button>
                  </div>

                  {revealed && (
                    <div className="mc-callout">
                      <strong>Answer</strong>
                      <span>{card.back}</span>
                    </div>
                  )}

                  <div className="mc-grid-stats">
                    <div className="mc-stat">
                      <span className="mc-stat-label">Repetitions</span>
                      <span className="mc-stat-value">{card.repetitions}</span>
                    </div>
                    <div className="mc-stat">
                      <span className="mc-stat-label">Interval</span>
                      <span className="mc-stat-value">{card.intervalDays}d</span>
                    </div>
                    <div className="mc-stat">
                      <span className="mc-stat-label">Ease Factor</span>
                      <span className="mc-stat-value">{card.easeFactor.toFixed(2)}</span>
                    </div>
                    <div className="mc-stat">
                      <span className="mc-stat-label">Next Due</span>
                      <span className="mc-stat-value">{new Date(card.nextReviewAt).toLocaleDateString()}</span>
                    </div>
                  </div>

                  <div className="mc-actions">
                    {SM2_QUALITY_RATINGS.map((item) => (
                      <button
                        key={item.quality}
                        type="button"
                        className={`mc-btn mc-btn-sm ${item.quality >= 4 ? 'mc-btn-good' : item.quality <= 2 ? 'mc-btn-danger' : ''}`}
                        disabled={isReviewing}
                        onClick={() => void reviewFlashcard(card.id, item.quality)}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </article>

      {/* Card C: Recipe Scaler & Allergen Checker */}
      <article className="mc-card">
        <header className="mc-card-head">
          <div className="mc-card-title">
            <ChefHat size={16} aria-hidden="true" />
            <h3>Recipe Scaler &amp; Allergen Checker</h3>
          </div>
        </header>
        <p className="mc-card-desc">
          Scale ingredient quantities for target servings, screen for avoided allergens, and calculate per-serving
          nutrition macros.
        </p>

        <form className="mc-form" onSubmit={(e) => void scaleRecipe(e)}>
          <div className="mc-row">
            <label className="mc-field">
              <span className="mc-label">Recipe Title</span>
              <input
                className="mc-input"
                value={recipeTitle}
                onChange={(e) => setRecipeTitle(e.target.value)}
              />
            </label>
            <label className="mc-field mc-field-sm">
              <span className="mc-label">Base Servings</span>
              <input
                className="mc-input"
                type="number"
                min="1"
                step="any"
                value={baseServings}
                onChange={(e) => setBaseServings(e.target.value)}
              />
            </label>
            <label className="mc-field mc-field-sm">
              <span className="mc-label">Target Servings</span>
              <input
                className="mc-input"
                type="number"
                min="1"
                step="any"
                value={targetServings}
                onChange={(e) => setTargetServings(e.target.value)}
              />
            </label>
          </div>

          <label className="mc-field">
            <span className="mc-label">Avoid Allergens (comma-separated)</span>
            <input
              className="mc-input"
              value={avoidAllergens}
              onChange={(e) => setAvoidAllergens(e.target.value)}
              placeholder="peanuts, dairy, gluten"
            />
          </label>

          <div className="mc-list">
            {ingredients.map((ing, idx) => (
              <div key={ing.key} className="mc-item">
                <div className="mc-item-head">
                  <span className="mc-label">Ingredient #{idx + 1}</span>
                  {ingredients.length > 1 && (
                    <button
                      type="button"
                      className="mc-btn mc-btn-sm mc-btn-danger"
                      onClick={() => removeIngredientRow(ing.key)}
                      aria-label={`Remove ingredient ${idx + 1}`}
                    >
                      <Trash2 size={12} aria-hidden="true" />
                      Remove
                    </button>
                  )}
                </div>
                <div className="mc-row">
                  <label className="mc-field">
                    <span className="mc-hint">Name</span>
                    <input
                      className="mc-input"
                      value={ing.name}
                      onChange={(e) => updateIngredient(ing.key, 'name', e.target.value)}
                    />
                  </label>
                  <label className="mc-field mc-field-sm">
                    <span className="mc-hint">Amount</span>
                    <input
                      className="mc-input"
                      type="number"
                      min="0"
                      step="any"
                      value={ing.amount}
                      onChange={(e) => updateIngredient(ing.key, 'amount', e.target.value)}
                    />
                  </label>
                  <label className="mc-field mc-field-sm">
                    <span className="mc-hint">Unit</span>
                    <input
                      className="mc-input"
                      value={ing.unit}
                      onChange={(e) => updateIngredient(ing.key, 'unit', e.target.value)}
                    />
                  </label>
                </div>
                <div className="mc-row">
                  <label className="mc-field">
                    <span className="mc-hint">Allergens (CSV)</span>
                    <input
                      className="mc-input"
                      value={ing.allergens}
                      onChange={(e) => updateIngredient(ing.key, 'allergens', e.target.value)}
                      placeholder="dairy, nuts"
                    />
                  </label>
                  <label className="mc-field mc-field-sm">
                    <span className="mc-hint">kcal</span>
                    <input
                      className="mc-input"
                      type="number"
                      min="0"
                      step="any"
                      value={ing.calories}
                      onChange={(e) => updateIngredient(ing.key, 'calories', e.target.value)}
                    />
                  </label>
                  <label className="mc-field mc-field-sm">
                    <span className="mc-hint">P / C / F (g)</span>
                    <div className="mc-row" style={{ gap: 4 }}>
                      <input
                        className="mc-input"
                        type="number"
                        min="0"
                        step="any"
                        aria-label="Protein grams"
                        value={ing.proteinG}
                        onChange={(e) => updateIngredient(ing.key, 'proteinG', e.target.value)}
                        style={{ flex: 1, minWidth: 48 }}
                      />
                      <input
                        className="mc-input"
                        type="number"
                        min="0"
                        step="any"
                        aria-label="Carbs grams"
                        value={ing.carbsG}
                        onChange={(e) => updateIngredient(ing.key, 'carbsG', e.target.value)}
                        style={{ flex: 1, minWidth: 48 }}
                      />
                      <input
                        className="mc-input"
                        type="number"
                        min="0"
                        step="any"
                        aria-label="Fat grams"
                        value={ing.fatG}
                        onChange={(e) => updateIngredient(ing.key, 'fatG', e.target.value)}
                        style={{ flex: 1, minWidth: 48 }}
                      />
                    </div>
                  </label>
                </div>
              </div>
            ))}
          </div>

          <div className="mc-actions">
            <button type="button" className="mc-btn" onClick={addIngredientRow}>
              <Plus size={14} aria-hidden="true" />
              Add Ingredient
            </button>
            <button type="submit" className="mc-btn mc-btn-primary" disabled={recipeBusy}>
              {recipeBusy ? 'Scaling…' : 'Scale Recipe'}
            </button>
          </div>
        </form>

        {recipeError && (
          <div className="mc-callout" data-tone="bad" role="alert">
            {recipeError}
          </div>
        )}

        {scaledRecipe && (
          <div className="mc-form">
            <div
              className="mc-callout"
              data-tone={scaledRecipe.matchedAllergens.length > 0 ? 'bad' : 'good'}
            >
              <strong>
                {scaledRecipe.matchedAllergens.length > 0 ? (
                  <>
                    <AlertTriangle size={14} aria-hidden="true" style={{ display: 'inline', verticalAlign: '-2px', marginRight: 6 }} />
                    Allergen Match: {scaledRecipe.matchedAllergens.join(', ')}
                  </>
                ) : (
                  <>
                    <CheckCircle2 size={14} aria-hidden="true" style={{ display: 'inline', verticalAlign: '-2px', marginRight: 6 }} />
                    No avoided allergens detected
                  </>
                )}
              </strong>
              <span>
                {scaledRecipe.title} scaled from {scaledRecipe.baseServings} to {scaledRecipe.targetServings} servings.
              </span>
            </div>

            <ul className="mc-sublist">
              {scaledRecipe.ingredients.map((item, i) => (
                <li key={`${item.name}-${i}`}>
                  <strong>
                    {item.amount} {item.unit}
                  </strong>{' '}
                  {item.name}
                </li>
              ))}
            </ul>

            <div className="mc-grid-stats">
              <div className="mc-stat">
                <span className="mc-stat-label">Calories / serving</span>
                <span className="mc-stat-value">{scaledRecipe.perServingMacros.calories} kcal</span>
              </div>
              <div className="mc-stat">
                <span className="mc-stat-label">Protein</span>
                <span className="mc-stat-value">{scaledRecipe.perServingMacros.proteinG} g</span>
              </div>
              <div className="mc-stat">
                <span className="mc-stat-label">Carbs</span>
                <span className="mc-stat-value">{scaledRecipe.perServingMacros.carbsG} g</span>
              </div>
              <div className="mc-stat">
                <span className="mc-stat-label">Fat</span>
                <span className="mc-stat-value">{scaledRecipe.perServingMacros.fatG} g</span>
              </div>
            </div>
          </div>
        )}
      </article>

      {/* Card D: Family Tree / Genealogy */}
      <article className="mc-card">
        <header className="mc-card-head">
          <div className="mc-card-title">
            <GitBranch size={16} aria-hidden="true" />
            <h3>Family Tree / Genealogy</h3>
          </div>
          <span className="mc-badge">{people.length} node{people.length === 1 ? '' : 's'}</span>
        </header>
        <p className="mc-card-desc">
          Add people with optional parent links (up to 2 parents) and traverse verified ancestors through the cycle-safe
          genealogy graph.
        </p>

        <form className="mc-form" onSubmit={(e) => void addPerson(e)}>
          <div className="mc-row">
            <label className="mc-field">
              <span className="mc-label">Full Name</span>
              <input
                className="mc-input"
                value={personName}
                onChange={(e) => setPersonName(e.target.value)}
                placeholder="e.g., Eleanor Vance"
              />
            </label>
            <label className="mc-field mc-field-sm">
              <span className="mc-label">Birth Year (optional)</span>
              <input
                className="mc-input"
                type="number"
                min="1000"
                max="2100"
                value={birthYear}
                onChange={(e) => setBirthYear(e.target.value)}
                placeholder="1962"
              />
            </label>
          </div>

          <div className="mc-row">
            <label className="mc-field">
              <span className="mc-label">Parent 1 (optional)</span>
              <select className="mc-select" value={parent1Id} onChange={(e) => setParent1Id(e.target.value)}>
                <option value="">None</option>
                {people.map((p) => (
                  <option key={p.id} value={p.id} disabled={p.id === parent2Id}>
                    {p.name} {p.birthYear ? `(${p.birthYear})` : ''}
                  </option>
                ))}
              </select>
            </label>
            <label className="mc-field">
              <span className="mc-label">Parent 2 (optional)</span>
              <select className="mc-select" value={parent2Id} onChange={(e) => setParent2Id(e.target.value)}>
                <option value="">None</option>
                {people.map((p) => (
                  <option key={p.id} value={p.id} disabled={p.id === parent1Id}>
                    {p.name} {p.birthYear ? `(${p.birthYear})` : ''}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="mc-actions">
            <button type="submit" className="mc-btn mc-btn-primary" disabled={genealogyBusy}>
              <Plus size={14} aria-hidden="true" />
              {genealogyBusy ? 'Adding…' : 'Add Person'}
            </button>
          </div>
        </form>

        <hr className="mc-divider" />

        <div className="mc-row">
          <label className="mc-field">
            <span className="mc-label">Inspect Ancestors for Person ID</span>
            <input
              className="mc-input mc-mono"
              value={selectedPersonId}
              onChange={(e) => setSelectedPersonId(e.target.value)}
              placeholder="Select from tree below or paste person ID"
            />
          </label>
          <button
            type="button"
            className="mc-btn"
            disabled={ancestorsBusy || !selectedPersonId.trim()}
            onClick={() => void loadAncestors(selectedPersonId)}
          >
            {ancestorsBusy ? 'Tracing…' : 'Trace Ancestors'}
          </button>
        </div>

        {genealogyError && (
          <div className="mc-callout" data-tone="bad" role="alert">
            {genealogyError}
          </div>
        )}

        {people.length > 0 && (
          <ul className="mc-list">
            {people.map((person) => (
              <li key={person.id} className="mc-item">
                <div className="mc-item-head">
                  <div className="mc-item-title">
                    <span>{person.name}</span>
                    {person.birthYear !== undefined && <span className="mc-badge">b. {person.birthYear}</span>}
                    <code className="mc-mono mc-hint">{person.id.slice(0, 8)}</code>
                  </div>
                  <button
                    type="button"
                    className="mc-btn mc-btn-sm"
                    disabled={ancestorsBusy}
                    onClick={() => {
                      setSelectedPersonId(person.id);
                      void loadAncestors(person.id);
                    }}
                  >
                    View Ancestors
                  </button>
                </div>
                {person.parentIds.length > 0 && (
                  <span className="mc-hint">
                    Parents:{' '}
                    {person.parentIds
                      .map((pid) => peopleById.get(pid)?.name ?? pid.slice(0, 8))
                      .join(', ')}
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}

        {ancestors !== null && (
          <div className="mc-callout" data-tone="good">
            <strong>
              Ancestors of {ancestorsForName} ({ancestors.length})
            </strong>
            {ancestors.length === 0 ? (
              <span>No recorded parents/ancestors for this person yet.</span>
            ) : (
              <ul className="mc-sublist">
                {ancestors.map((anc) => (
                  <li key={anc.id}>
                    <strong>{anc.name}</strong>
                    {anc.birthYear !== undefined ? ` (b. ${anc.birthYear})` : ''} —{' '}
                    <code className="mc-mono">{anc.id.slice(0, 8)}</code>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </article>
    </div>
  );
}
