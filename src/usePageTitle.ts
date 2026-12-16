import { useEffect } from 'react';

export function usePageTitle(title: string, focusHeading = true) {
  useEffect(() => {
    document.title = `${title} · swapr`;
    if (focusHeading) {
      document.querySelector('h1')?.focus();
    }
  }, [title, focusHeading]);
}
