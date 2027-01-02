import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { useLoadedProfile } from './profile';
import { roundLimit, splitRounds } from './splitRounds';
import { isUnauthorized } from './api';
import { useUserService, type CategoryNode } from './userService';
import { usePageTitle } from './usePageTitle';

interface Group {
  parent: CategoryNode | null;
  nodes: CategoryNode[];
}

interface Round {
  level: number;
  groups: Group[];
}

type Loaded = { status: 'loading' } | { status: 'failed' } | { status: 'loaded'; roots: CategoryNode[] };

const levelTitles = ['Pick your topics', 'Pick your subtopics', 'Pick your categories'];
const categoryLevel = 2;

function childGroups(level: Group[], selected: Set<string>): Group[] {
  return level
    .flatMap((group) => group.nodes)
    .filter((candidate) => selected.has(candidate.id) && candidate.children.length > 0)
    .map((parent) => ({ parent, nodes: parent.children }));
}

function fitsRounds(nodes: CategoryNode[]): boolean {
  return nodes.length <= roundLimit && nodes.every((child) => fitsRounds(child.children));
}

function buildPlan(roots: CategoryNode[], selected: Set<string>): Round[] {
  const plan: Round[] = [];
  let level: Group[] = [{ parent: null, nodes: roots }];
  for (let depth = 0; level.length > 0; depth++) {
    for (const round of splitRounds(level.map((group) => group.nodes))) {
      plan.push({ level: depth, groups: round.map((nodes) => level.find((group) => group.nodes === nodes) as Group) });
    }
    level = childGroups(level, selected);
  }
  return plan;
}

function withDescendants(node: CategoryNode): string[] {
  return [node.id, ...node.children.flatMap(withDescendants)];
}

function allIds(nodes: CategoryNode[]): Set<string> {
  return new Set(nodes.flatMap(withDescendants));
}

export default function Questionnaire() {
  usePageTitle('Interests', false);
  const userService = useUserService();
  const { profile, replace } = useLoadedProfile();
  const navigate = useNavigate();
  const [redo] = useState(profile.onboarded);
  const [loaded, setLoaded] = useState<Loaded>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [index, setIndex] = useState(0);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);

  const load = useEffectEvent(() =>
    Promise.all([userService.getTaxonomy(), redo ? userService.getInterests() : Promise.resolve(null)]),
  );

  useEffect(() => {
    let active = true;
    load().then(
      ([roots, interests]) => {
        if (!active) {
          return;
        }
        if (roots.length === 0 || !fitsRounds(roots)) {
          setLoaded({ status: 'failed' });
          return;
        }
        const known = allIds(roots);
        setSelected(new Set(interests?.categoryIds.filter((id) => known.has(id)) ?? []));
        setLoaded({ status: 'loaded', roots });
      },
      (error: unknown) => active && !isUnauthorized(error) && setLoaded({ status: 'failed' }),
    );
    return () => {
      active = false;
    };
  }, [attempt]);

  useEffect(() => {
    heading.current?.focus();
  }, [index, loaded.status]);

  if (loaded.status === 'loading') {
    return <p>Loading…</p>;
  }

  if (loaded.status === 'failed') {
    return (
      <div className="load-failed">
        <p>Couldn&apos;t load categories</p>
        <button
          type="button"
          className="button button-primary"
          onClick={() => {
            setLoaded({ status: 'loading' });
            setAttempt((current) => current + 1);
          }}
        >
          Retry
        </button>
      </div>
    );
  }

  const plan = buildPlan(loaded.roots, selected);
  const round = plan[index];
  const lastRound = index === plan.length - 1;
  const saveLabel = lastRound && round.level >= categoryLevel;
  const rootsMissing = round.level === 0 && !round.groups.some((group) => group.nodes.some((n) => selected.has(n.id)));

  function toggle(category: CategoryNode) {
    const next = new Set(selected);
    if (next.has(category.id)) {
      withDescendants(category).forEach((id) => next.delete(id));
    } else {
      next.add(category.id);
    }
    setSelected(next);
  }

  async function save() {
    setSaving(true);
    setSaveFailed(false);
    try {
      await userService.replaceInterests([...selected]);
      replace({ ...profile, onboarded: true });
      if (redo) {
        navigate('/profile', { state: { interestsSaved: true } });
      } else {
        navigate('/');
      }
    } catch (error) {
      setSaveFailed(!isUnauthorized(error));
      setSaving(false);
    }
  }

  function advance() {
    if (lastRound) {
      void save();
    } else {
      setIndex(index + 1);
    }
  }

  return (
    <div className="questionnaire">
      <p className="progress">
        Step {index + 1} of {plan.length}
      </p>
      <h1 ref={heading} tabIndex={-1}>
        {levelTitles[Math.min(round.level, levelTitles.length - 1)]}
      </h1>
      {!redo && index === 0 && <p>Tell us what you&apos;re into first, so we can pick items for your home feed.</p>}
      {round.groups.map((group) => (
        <section key={group.parent?.id ?? 'roots'}>
          {group.parent !== null && <h2>{group.parent.name}</h2>}
          <div className="bubbles">
            {group.nodes.map((category) => (
              <button
                key={category.id}
                type="button"
                className="bubble"
                aria-pressed={selected.has(category.id)}
                onClick={() => toggle(category)}
              >
                {category.name}
              </button>
            ))}
          </div>
        </section>
      ))}
      {rootsMissing && <p>Pick at least one topic</p>}
      {saveFailed && (
        <p className="error" role="alert">
          Couldn&apos;t save your interests. Try again.
        </p>
      )}
      <div className="actions">
        {index > 0 && (
          <button
            type="button"
            className="button button-secondary"
            disabled={saving}
            onClick={() => setIndex(index - 1)}
          >
            Back
          </button>
        )}
        <button
          type="button"
          className="button button-primary"
          disabled={rootsMissing || saving}
          onClick={advance}
        >
          {saving ? 'Saving…' : saveLabel ? 'Save interests' : 'Next'}
        </button>
        {redo && (
          <button
            type="button"
            className="button button-link"
            disabled={saving}
            onClick={() => navigate('/profile')}
          >
            Cancel
          </button>
        )}
      </div>
    </div>
  );
}
