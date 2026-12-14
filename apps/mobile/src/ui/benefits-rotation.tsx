import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { AccessibilityInfo, Animated, AppState } from "react-native";

const DURATION_MS = 5000;
export const EXAMPLE_COUNT = 3;
type Progress = { index: number; remaining: number };
const ProgressContext = createContext<Progress | null>(null);
const newProgress = (): Progress => ({ index: 0, remaining: DURATION_MS });

/** Only public example position is shared across tabs. No timer runs in the scope itself. */
export function BenefitsRotationScope({ children }: { children: ReactNode }) {
  const [progress] = useState(newProgress);
  return (
    <ProgressContext.Provider value={progress}>
      {children}
    </ProgressContext.Provider>
  );
}

export function useBenefitsSlide() {
  const [local] = useState(newProgress);
  const shared = useContext(ProgressContext) ?? local;
  const [index, setIndex] = useState(() => shared.index);
  const [opacity] = useState(() => new Animated.Value(1));
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined,
      deadline = 0;
    let live = true,
      reduceMotion = true,
      preferenceChanged = false;
    // Animated.Value.setValue stops any running animation before restoring full opacity.
    const resetFade = () => opacity.setValue(1);
    const pause = () => {
      if (timer !== undefined) {
        clearTimeout(timer);
        timer = undefined;
        shared.remaining = Math.max(0, deadline - performance.now());
      }
      resetFade();
    };
    const schedule = () => {
      if (!live || timer !== undefined) return;
      deadline = performance.now() + shared.remaining;
      timer = setTimeout(() => {
        timer = undefined;
        if (!live) return;
        shared.index = (shared.index + 1) % EXAMPLE_COUNT;
        shared.remaining = DURATION_MS;
        setIndex(shared.index);
        if (!reduceMotion) {
          opacity.setValue(0.55);
          Animated.timing(opacity, {
            toValue: 1,
            duration: 180,
            useNativeDriver: true,
            isInteraction: false,
          }).start();
        }
        schedule();
      }, shared.remaining);
    };
    const app = AppState.addEventListener("change", (state) =>
      state === "active" ? schedule() : pause(),
    );
    const preference = AccessibilityInfo.addEventListener(
      "reduceMotionChanged",
      (value) => {
        preferenceChanged = true;
        reduceMotion = value;
        if (value) resetFade();
      },
    );
    void AccessibilityInfo.isReduceMotionEnabled()
      .then((value) => {
        if (live && !preferenceChanged) reduceMotion = value;
      })
      .catch(() => {
        /* Default to no animation when the preference cannot be read. */
      });
    if (AppState.currentState === "active") schedule();
    return () => {
      live = false;
      pause();
      app.remove();
      preference.remove();
    };
  }, [shared, opacity]);
  return { number: index + 1, opacity };
}
