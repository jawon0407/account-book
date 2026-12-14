import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Animated, Easing, Pressable, StyleSheet, View } from "react-native";
import { pieSectors } from "../ledger/dashboard-analysis-model";
import {
  pieDiameter,
  selectedPieScale,
  pieCanvasSize,
} from "./dashboard-pie-dimensions";
import { sliceColor, sliceOutlineColor } from "./dashboard-pie-palette";
import { colors } from "./theme";

export { sliceColor, sliceColors } from "./dashboard-pie-palette";

type Part = ReturnType<typeof pieSectors>[number];

function hitSector(
  groups: Part[][],
  canvas: number,
  disk: number,
  selected: number,
  x: number,
  y: number,
) {
  const dx = x - canvas / 2,
    dy = y - canvas / 2;
  const distance = Math.hypot(dx, dy);
  if (!(distance > 0 && distance <= (disk * selectedPieScale) / 2)) return;
  const signed = (Math.atan2(dx, -dy) * 180) / Math.PI; // From twelve clockwise.
  const angle = signed < 0 ? signed + 360 : signed;
  const group = groups.find((parts) => {
    const last = parts[parts.length - 1]!;
    return angle < last.start + last.sweep;
  });
  const index = group?.[0]?.index;
  if (distance <= disk / 2 || index === selected) return index;
}

// A strip lies entirely on the category side of the ray, not over its neighbor.
function radialStrip(
  radius: number,
  width: number,
  color: string,
  end: boolean,
) {
  return {
    position: "absolute" as const,
    top: 0,
    left: radius - (end ? width : 0),
    width,
    height: radius,
    backgroundColor: color,
  };
}

/** One half-plane intersection paints up to 180°. Only single-part slices
 * clip their radial edges here, so even a sub-pixel slice stays inside its fill. */
function WedgePart({
  part,
  size,
  selected,
  drawRays,
  stroke,
}: {
  part: Part;
  size: number;
  selected: boolean;
  drawRays: boolean;
  stroke: number;
}) {
  const { index, start, sweep } = part;
  const half = size / 2;
  const square = { width: size, height: size };
  const ink = selected ? sliceOutlineColor(index) : colors.surface;
  return (
    <View
      style={[
        StyleSheet.absoluteFill,
        { transform: [{ rotate: start + "deg" }] },
      ]}
    >
      <View
        style={{
          position: "absolute",
          left: half,
          top: 0,
          width: half,
          height: size,
          overflow: "hidden",
        }}
      >
        <View
          style={{
            position: "absolute",
            left: -half,
            top: 0,
            ...square,
            transform: [{ rotate: sweep + "deg" }],
          }}
        >
          <View
            style={{
              width: half,
              height: size,
              backgroundColor: sliceColor(index),
              overflow: "hidden",
            }}
          >
            {selected && (
              <View
                style={{
                  position: "absolute",
                  ...square,
                  borderRadius: half,
                  borderWidth: stroke,
                  borderColor: ink,
                }}
              />
            )}
            {drawRays && (
              <View
                style={{
                  position: "absolute",
                  ...square,
                  transform: [{ rotate: -sweep + "deg" }],
                }}
              >
                <View style={radialStrip(half, stroke, ink, false)} />
              </View>
            )}
            {drawRays && <View style={radialStrip(half, stroke, ink, true)} />}
          </View>
        </View>
      </View>
    </View>
  );
}

const PieWedge = memo(function PieWedge({
  parts,
  size,
  inset,
  selected,
  animate,
  full,
}: {
  parts: Part[];
  size: number;
  inset: number;
  selected: boolean;
  animate: boolean | null;
  full: boolean;
}) {
  const target = selected ? selectedPieScale : 1;
  const [scale] = useState(() => new Animated.Value(target));
  const previous = useRef(target);
  useLayoutEffect(() => {
    const changed = previous.current !== target;
    previous.current = target;
    if (animate !== true) {
      scale.setValue(target);
      return;
    }
    if (!changed) return;
    const tween = Animated.timing(scale, {
      toValue: target,
      duration: 180,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
      isInteraction: false,
    });
    tween.start();
    return () => tween.stop();
  }, [animate, target, scale]);
  const sweep = parts.reduce((total, p) => total + p.sweep, 0);
  // Half a 1.8dp divider on each adjacent unselected wedge. Thinner rays let
  // tiny categories retain a visible center instead of disappearing in a line.
  const stroke = Math.min(
    selected ? 2.5 : 0.9,
    (sweep / 360) * Math.PI * size * 0.22,
  );
  return (
    <Animated.View
      pointerEvents="none"
      style={{
        position: "absolute",
        left: inset,
        top: inset,
        width: size,
        height: size,
        borderRadius: size / 2,
        overflow: "hidden",
        transform: [{ scale: animate === true ? scale : target }],
      }}
    >
      {parts.map((part, i) => (
        <WedgePart
          key={i}
          part={part}
          size={size}
          selected={selected}
          drawRays={!full && parts.length === 1}
          stroke={stroke}
        />
      ))}
      {/* A majority slice can end in a tiny second clip (52% = 180° + 7.2°).
          Its true edges each have at least a quadrant of fill on the inside:
          paint them over both parts, clipped only by this wedge's outer disk. */}
      {!full &&
        parts.length > 1 &&
        [parts[0]!.start, parts[0]!.start + sweep].map((angle, i) => (
          <View
            key={i === 0 ? "start-ray" : "end-ray"}
            style={[
              StyleSheet.absoluteFill,
              { transform: [{ rotate: angle + "deg" }] },
            ]}
          >
            <View
              style={radialStrip(
                size / 2,
                stroke,
                selected ? sliceOutlineColor(parts[0]!.index) : colors.surface,
                i === 1,
              )}
            />
          </View>
        ))}
    </Animated.View>
  );
});

/** Amounts never leave the native view tree: no network/WebView or generated image. */
export function AnalysisPie({
  ratios,
  animate,
  selectedIndex = 0,
  onSelect,
}: {
  ratios: readonly number[];
  animate: boolean | null;
  selectedIndex?: number;
  onSelect?: (index: number) => void;
}) {
  const [width, setWidth] = useState(pieCanvasSize);
  const [settled, setSettled] = useState(animate === false);
  const finish = useCallback(() => setSettled(true), []);
  useLayoutEffect(() => {
    if (settled) return;
    if (animate === false) finish();
    if (animate === null) {
      // Never flash a completely painted pie and then play a late preference reply.
      const frame = requestAnimationFrame(finish);
      return () => cancelAnimationFrame(frame);
    }
  }, [animate, settled, finish]);
  const canvas = Math.min(pieCanvasSize, width);
  const size = Math.min(pieDiameter, canvas / selectedPieScale);
  const groups = useMemo(() => {
    const byCategory: Part[][] = [];
    for (const part of pieSectors(ratios)) {
      const last = byCategory[byCategory.length - 1];
      if (last?.[0]?.index === part.index) last.push(part);
      else byCategory.push([part]);
    }
    return byCategory;
  }, [ratios]);
  return (
    <View
      style={styles.frame}
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
    >
      <View
        style={{
          width: canvas,
          height: canvas,
          overflow: "hidden",
          opacity: !settled && animate === null ? 0 : 1,
        }}
      >
        {groups.map((parts) => (
          <PieWedge
            key={parts[0]!.index}
            parts={parts}
            size={size}
            inset={(canvas - size) / 2}
            selected={parts[0]!.index === selectedIndex}
            animate={animate}
            full={groups.length === 1}
          />
        ))}
        {!settled && animate === true && (
          <PieSweep size={canvas} finish={finish} />
        )}
        {onSelect && (
          <Pressable
            testID="analysis-pie-touch"
            accessible={false}
            style={StyleSheet.absoluteFill}
            onPress={({ nativeEvent: { locationX, locationY } }) => {
              const index = hitSector(
                groups,
                canvas,
                size,
                selectedIndex,
                locationX,
                locationY,
              );
              if (index !== undefined) onSelect(index);
            }}
          />
        )}
      </View>
    </View>
  );
}

// Two masks over the existing disk; only their transforms run per frame,
// on the native driver. No sector is rebuilt, and no legend row is delayed.
const PieSweep = memo(function PieSweep({
  size,
  finish,
}: {
  size: number;
  finish: () => void;
}) {
  const [progress] = useState(() => new Animated.Value(0));
  const rotations = useMemo(
    () =>
      [0, 0.5].map((from) =>
        progress.interpolate({
          inputRange: [from, from + 0.5],
          outputRange: ["0deg", "180deg"],
          extrapolate: "clamp",
        }),
      ),
    [progress],
  );
  useEffect(() => {
    let live = true;
    const sweep = Animated.timing(progress, {
      toValue: 1,
      duration: 300,
      useNativeDriver: true,
      isInteraction: false,
    });
    sweep.start(() => {
      if (live) finish(); // A native interruption must also uncover the final chart.
    });
    return () => {
      live = false;
      sweep.stop();
    };
  }, [progress, finish]);
  const half = size / 2;
  return (
    <>
      {rotations.map((rotate, i) => {
        const x = i === 0 ? half : 0;
        return (
          <View
            key={i}
            pointerEvents="none"
            style={{
              position: "absolute",
              top: 0,
              left: x,
              width: half,
              height: size,
              overflow: "hidden",
            }}
          >
            <Animated.View
              style={{
                position: "absolute",
                top: 0,
                left: -x,
                width: size,
                height: size,
                transform: [{ rotate }],
              }}
            >
              <View
                style={{
                  position: "absolute",
                  top: 0,
                  left: x,
                  width: half,
                  height: size,
                  backgroundColor: colors.surface,
                }}
              />
            </Animated.View>
          </View>
        );
      })}
    </>
  );
});
const styles = StyleSheet.create({
  frame: { width: pieCanvasSize, maxWidth: "100%", alignItems: "center" },
});
