import type { CategoryNode } from './userService';

const levelLabels = ['Topic', 'Subtopic', 'Category'];

export function categoryPath(nodes: CategoryNode[], id: string | null): CategoryNode[] {
  for (const node of nodes) {
    if (node.id === id) {
      return [node];
    }
    const below = categoryPath(node.children, id);
    if (below.length > 0) {
      return [node, ...below];
    }
  }
  return [];
}

interface Props {
  roots: CategoryNode[];
  path: CategoryNode[];
  pick: (id: string | null) => void;
  emptyLabel?: string;
  errorId?: string;
}

export default function CategoryFilter({ roots, path, pick, emptyLabel = 'All', errorId }: Props) {
  return (
    <div className="filter">
      {levelLabels.map((label, level) => {
        const options = level === 0 ? roots : path[level - 1]?.children;
        if (options === undefined || options.length === 0) {
          return null;
        }
        return (
          <div className="field" key={label}>
            <label htmlFor={`category-${level}`}>{label}</label>
            <select
              id={`category-${level}`}
              value={path[level]?.id ?? ''}
              aria-invalid={errorId !== undefined || undefined}
              aria-describedby={errorId}
              onChange={(event) => pick(event.target.value || (path[level - 1]?.id ?? null))}
            >
              <option value="">{emptyLabel}</option>
              {options.map((node) => (
                <option key={node.id} value={node.id}>
                  {node.name}
                </option>
              ))}
            </select>
          </div>
        );
      })}
    </div>
  );
}
