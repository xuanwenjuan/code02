import { useCallback, useEffect, useRef } from 'react';
import { useCanvasStore } from '@/store/useCanvasStore';
import type { HistoryState } from '@/types';

interface UseHistoryOptions {
  onRestore: (state: HistoryState) => void;
  getCurrentState: () => Promise<HistoryState>;
  autoSaveInterval?: number;
}

export const useHistory = ({
  onRestore,
  getCurrentState,
  autoSaveInterval
}: UseHistoryOptions) => {
  const {
    pushHistory,
    undo,
    redo,
    canUndo,
    canRedo,
    clearHistory,
    isPainting
  } = useCanvasStore();

  const lastSavedRef = useRef<number>(0);

  const saveState = useCallback(async () => {
    const state = await getCurrentState();
    pushHistory(state);
  }, [getCurrentState, pushHistory]);

  const handleUndo = useCallback(() => {
    const state = undo();
    if (state) {
      onRestore(state);
    }
  }, [undo, onRestore]);

  const handleRedo = useCallback(() => {
    const state = redo();
    if (state) {
      onRestore(state);
    }
  }, [redo, onRestore]);

  useEffect(() => {
    if (!autoSaveInterval || autoSaveInterval <= 0) return;

    const interval = setInterval(() => {
      if (!isPainting && Date.now() - lastSavedRef.current > autoSaveInterval) {
        lastSavedRef.current = Date.now();
      }
    }, autoSaveInterval);

    return () => clearInterval(interval);
  }, [autoSaveInterval, isPainting]);

  return {
    saveState,
    handleUndo,
    handleRedo,
    canUndo: canUndo(),
    canRedo: canRedo(),
    clearHistory
  };
};
