import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Animated, StyleSheet, View } from "react-native";
import { Text } from "./app-typography";
import { ink, panelStyles as s } from "./dashboard-panels";

const H = 112,
  PAD = 4;
function Series({
  values,
  domain,
  other,
  width,
  color,
}: {
  values: number[];
  domain: number;
  other: number;
  width: number;
  color: string;
}) {
  const prev = [0, ...values];
  const y = (v: number) => H - PAD - (v / domain) * (H - PAD * 2);
  return (
    <>
      {values.map((v, i) => {
        const x = PAD + (i * (width - 2 * PAD)) / other,
          dx = (width - 2 * PAD) / other;
        const y0 = y(prev[i]!),
          y1 = y(v),
          dy = y1 - y0,
          len = Math.hypot(dx, dy);
        return (
          <View
            key={i}
            style={{
              position: "absolute",
              left: x + dx / 2 - len / 2,
              top: (y0 + y1) / 2 - 1,
              height: 2.5,
              width: len,
              borderRadius: 1.5,
              backgroundColor: color,
              transform: [{ rotate: Math.atan2(dy, dx) + "rad" }],
            }}
          />
        );
      })}
    </>
  );
}

/** Native Views draw dynamic ledger data; no external scripts, webview or loading URLs. */
export function LinePlot({
  current,
  previous,
  days,
  identity,
  label,
}: {
  current: number[];
  previous: number[];
  days: number;
  identity: string;
  label: string;
}) {
  const [width, setWidth] = useState(0);
  const [motion, setMotion] = useState(false);
  const reveal = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    let mounted = true;
    const listener = AccessibilityInfo.addEventListener(
      "reduceMotionChanged",
      (reduced) => {
        if (mounted) setMotion(!reduced);
      },
    );
    void AccessibilityInfo.isReduceMotionEnabled()
      .then((reduced) => {
        if (mounted) setMotion(!reduced);
      })
      .catch(() => {});
    return () => {
      mounted = false;
      listener.remove();
    };
  }, []);
  useEffect(() => {
    reveal.stopAnimation();
    reveal.setValue(motion ? 0 : 1);
    if (motion) {
      const fx = Animated.timing(reveal, {
        toValue: 1,
        duration: 400,
        useNativeDriver: false,
      });
      fx.start();
      return () => fx.stop();
    }
  }, [identity, motion, reveal]);
  const domain = Math.max(1, ...current, ...previous);
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={label}>
      <View
        style={{ height: H }}
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      >
        {[0, 1, 2].map((i) => (
          <View
            key={i}
            style={{
              position: "absolute",
              left: 0,
              right: 0,
              top: PAD + (i * (H - 2 * PAD)) / 2,
              borderBottomWidth: StyleSheet.hairlineWidth,
              borderColor: ink.border,
            }}
          />
        ))}
        {width > 2 * PAD && (
          <Animated.View
            style={{
              height: H,
              width: reveal.interpolate({
                inputRange: [0, 1],
                outputRange: [0, width],
              }),
              overflow: "hidden",
            }}
          >
            <Series
              width={width}
              values={previous}
              domain={domain}
              other={days}
              color={ink.old}
            />
            <Series
              width={width}
              values={current}
              domain={domain}
              other={days}
              color={ink.blue}
            />
          </Animated.View>
        )}
      </View>
      <View style={s.row}>
        <Text style={s.muted}>월초</Text>
        <Text style={s.muted}>{days}일</Text>
      </View>
    </View>
  );
}
