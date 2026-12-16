import { useEffect, useEffectEvent, useState } from 'react';
import { useNavigate } from 'react-router';
import { useLoadedProfile } from './profile';
import { roundLimit, splitRounds } from './splitRounds';
import { isUnauthorized, useUserService, type CategoryNode } from './userService';

interface Group {
  parent: CategoryNode | null;
  nodes: CategoryNode[];
}

type Taxonomy = { status: 'loading' } | { status: 'failed' } | { status: 'loaded'; roots: CategoryNode[] };

const levelTitles = ['Pick your topics', 'Pick your subtopics', 'Pick your categories'];

function childGroups(level: Group[], selected: Set<string>): Group[] {
  return level
    .flatMap((group) => group.nodes)
    .filter((candidate) => selected.has(candidate.id) && candidate.children.length > 0)
    .map((parent) => ({ parent, nodes: parent.children }));
}

function fitsRounds(nodes: CategoryNode[]): boolean {
  return nodes.length <= roundLimit && nodes.every((child) => fitsRounds(child.children));
}

export default function Questionnaire() {
  const userService = useUserService();
  const { profile, replace } = useLoadedProfile();
  const navigate = useNavigate();
  const [taxonomy, setTaxonomy] = useState<Taxonomy>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [level, setLevel] = useState<Group[]>([]);
  const [levelIndex, setLevelIndex] = useState(0);
  const [roundIndex, setRoundIndex] = useState(0);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);

  const load = useEffectEvent(() => userService.getTaxonomy());

  useEffect(() => {
    let active = true;
    load().then(
      (roots) => {
        if (active && (roots.length === 0 || !fitsRounds(roots))) {
          setTaxonomy({ status: 'failed' });
        } else if (active) {
          setLevel([{ parent: null, nodes: roots }]);
          setTaxonomy({ status: 'loaded', roots });
        }
      },
      (error: unknown) => active && !isUnauthorized(error) && setTaxonomy({ status: 'failed' }),
    );
    return () => {
      active = false;
    };
  }, [attempt]);

  if (taxonomy.status === 'loading') {
    return <p>Loading…</p>;
  }

  if (taxonomy.status === 'failed') {
    return (
      <div className="load-failed">
        <p>Couldn&apos;t load categories</p>
        <button
          type="button"
          onClick={() => {
            setTaxonomy({ status: 'loading' });
            setAttempt((current) => current + 1);
          }}
        >
          Retry
        </button>
      </div>
    );
  }

  const rounds = splitRounds(level.map((group) => group.nodes)).map((round) =>
    round.map((nodes) => level.find((group) => group.nodes === nodes) as Group),
  );
  const lastRound = roundIndex === rounds.length - 1;
  const nextLevel = childGroups(level, selected);
  const finishing = levelIndex > 0 && lastRound && nextLevel.length === 0;
  const rootsMissing = levelIndex === 0 && !level.some((group) => group.nodes.some((n) => selected.has(n.id)));

  function toggle(id: string) {
    const next = new Set(selected);
    if (!next.delete(id)) {
      next.add(id);
    }
    setSelected(next);
  }

  async function save() {
    setSaving(true);
    setSaveFailed(false);
    try {
      await userService.replaceInterests([...selected]);
      replace({ ...profile, onboarded: true });
      navigate('/');
    } catch (error) {
      setSaveFailed(!isUnauthorized(error));
      setSaving(false);
    }
  }

  function advance() {
    if (!lastRound) {
      setRoundIndex(roundIndex + 1);
    } else if (nextLevel.length === 0) {
      void save();
    } else {
      setLevel(nextLevel);
      setLevelIndex(levelIndex + 1);
      setRoundIndex(0);
    }
  }

  return (
    <div className="questionnaire">
      <h1>{levelTitles[Math.min(levelIndex, levelTitles.length - 1)]}</h1>
      {rounds[roundIndex].map((group) => (
        <section key={group.parent?.id ?? 'roots'}>
          {group.parent !== null && <h2>{group.parent.name}</h2>}
          <div className="bubbles">
            {group.nodes.map((category) => (
              <button
                key={category.id}
                type="button"
                className="bubble"
                aria-pressed={selected.has(category.id)}
                onClick={() => toggle(category.id)}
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
      <button type="button" disabled={rootsMissing || saving} onClick={advance}>
        {finishing ? 'Finish' : 'Next'}
      </button>
    </div>
  );
}
