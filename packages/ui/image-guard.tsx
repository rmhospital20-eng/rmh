'use client';
import { useEffect } from 'react';

// A courtesy deterrent, not download protection. Never intercept text or document actions.
export function ImageGuard() {
  useEffect(() => {
    const protect = (event: Event) => {
      if (
        event.target instanceof Element &&
        event.target.closest('img, [data-protected-image], .brand svg')
      ) {
        event.preventDefault();
      }
    };
    document.addEventListener('contextmenu', protect);
    document.addEventListener('dragstart', protect);
    return () => {
      document.removeEventListener('contextmenu', protect);
      document.removeEventListener('dragstart', protect);
    };
  }, []);
  return null;
}
