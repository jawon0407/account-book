// @vitest-environment jsdom
import { createRequire } from "node:module";
import { act, createElement as h, type ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AnalysisPie } from "./dashboard-analysis-pie";

type Style = Record<string, unknown>;
type Host = {
  children?: ReactNode;
  style?: Style | Style[];
  onLayout?: (event: { nativeEvent: { layout: { width: number } } }) => void;
};
const native = vi.hoisted(() => ({
  interrupt: () => {},
  runs: [] as {
    duration: number;
    toValue: number;
    useNativeDriver: boolean;
    isInteraction: boolean;
  }[],
}));
vi.mock("react-native", async () => {
  const { createElement } = await import("react");
  const view =
    (tag: string) =>
    ({ children, style, onLayout }: Host) =>
      createElement(
        "div",
        {
          "data-view": tag,
          "data-measurable": onLayout ? true : undefined,
          onDoubleClick: onLayout
            ? (event: { clientX: number }) =>
                onLayout({ nativeEvent: { layout: { width: event.clientX } } })
            : undefined,
          "data-style": JSON.stringify(
            Object.assign({}, ...[style].flat().filter(Boolean)),
          ),
        },
        children,
      );
  return {
    View: view("static"),
    Easing: {
      out: (fn: (n: number) => number) => (n: number) => 1 - fn(1 - n),
      cubic: (n: number) => n ** 3,
    },
    Pressable: ({
      testID,
      onPress,
    }: {
      testID?: string;
      onPress?: (event: {
        nativeEvent: { locationX: number; locationY: number };
      }) => void;
    }) =>
      createElement("button", {
        "data-control": testID,
        onClick: (event: { clientX: number; clientY: number }) =>
          onPress?.({
            nativeEvent: { locationX: event.clientX, locationY: event.clientY },
          }),
      }),
    Animated: {
      View: view("animated"),
      Value: class {
        constructor(public value: number) {}
        setValue(value: number) {
          this.value = value;
        }
        interpolate(config: object) {
          return config;
        }
      },
      timing(
        value: { setValue: (value: number) => void },
        config: (typeof native.runs)[number],
      ) {
        let timer: ReturnType<typeof setTimeout>;
        return {
          start(done?: (end: { finished: boolean }) => void) {
            native.runs.push(config);
            timer = setTimeout(() => {
              value.setValue(config.toValue);
              done?.({ finished: true });
            }, config.duration);
            native.interrupt = () => {
              clearTimeout(timer);
              done?.({ finished: false });
            };
          },
          stop() {
            clearTimeout(timer);
          },
        };
      },
    },
    StyleSheet: {
      create: (v: unknown) => v,
      absoluteFill: {
        position: "absolute",
        top: 0,
        bottom: 0,
        left: 0,
        right: 0,
      },
    },
  };
});
const { createRoot } = createRequire(import.meta.url)("react-dom/client") as {
  createRoot(node: HTMLElement): {
    render(node: ReactNode): void;
    unmount(): void;
  };
};
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  native.runs.length = 0;
  root = createRoot(document.body.appendChild(document.createElement("main")));
});
afterEach(async () => {
  await act(() => root.unmount());
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
const render = (animate: boolean | null, ratios = [0.75, 0.25]) =>
  act(() => {
    root.render(h(AnalysisPie, { animate, ratios }));
  });
const masks = () =>
  Array.from(document.querySelectorAll('[data-view="animated"]')).filter(
    (el) => typeof style(el).transform?.[0]?.rotate === "object",
  );
const style = (el: Element) => JSON.parse(el.getAttribute("data-style")!);

it("reveals the top-right quarter first, then the left half, without blocking rows or replaying on rerender", async () => {
  await render(true);
  const [right, left] = masks();
  expect(masks()).toHaveLength(2);
  // The static disk is already complete. Two independently clipped covers turn
  // clockwise in sequence, right from 12→6, then left from 6→12.
  for (const [mask, x, from, to] of [
    [right!, 81, 0, 0.5],
    [left!, 0, 0.5, 1],
  ] as const) {
    expect(style(mask.parentElement!)).toMatchObject({
      left: x,
      width: 81,
      height: 162,
      overflow: "hidden",
    });
    expect(style(mask)).toMatchObject({
      width: 162,
      height: 162,
      transform: [
        {
          rotate: {
            inputRange: [from, to],
            outputRange: ["0deg", "180deg"],
            extrapolate: "clamp",
          },
        },
      ],
    });
    expect(style(mask.firstElementChild!)).toMatchObject({
      left: x,
      width: 81,
      height: 162,
    });
  }
  expect(native.runs).toHaveLength(1);
  expect(native.runs[0]).toMatchObject({
    duration: 300,
    useNativeDriver: true,
    isInteraction: false,
  });
  await act(() => {
    vi.advanceTimersByTime(150);
  });
  await render(true, [0.75, 0.25]); // Same values, fresh array on an accordion toggle.
  await act(() => {
    vi.advanceTimersByTime(149);
  });
  expect(masks()).toHaveLength(2);
  await act(() => {
    vi.advanceTimersByTime(1);
  });
  expect(masks()).toHaveLength(0);
  await render(true, [0.25, 0.75]);
  expect(native.runs).toHaveLength(1);
  expect(document.querySelector('[data-style*="#F4A499"]')).not.toBeNull();
});

it("shows the entire pie immediately under reduced motion, even if motion is allowed later", async () => {
  await render(false);
  expect(masks()).toHaveLength(0);
  expect(document.querySelector('[data-style*="#F7C394"]')).not.toBeNull();
  await render(true);
  expect(native.runs).toHaveLength(0);
});

it("removes a running cover as soon as reduced motion is enabled without replaying it", async () => {
  await render(true);
  await act(() => {
    vi.advanceTimersByTime(60);
  });
  await render(false);
  expect(masks()).toHaveLength(0);
  await render(true);
  expect(masks()).toHaveLength(0);
  expect(native.runs).toHaveLength(1);
});

it("does not flash a complete pie before a prompt OS reply, or take it away after a late reply", async () => {
  const hidden = () =>
    [...document.querySelectorAll("[data-style]")].some(
      (el) => style(el).opacity === 0,
    );
  await render(null);
  expect(hidden()).toBe(true);
  await render(true);
  expect(masks()).toHaveLength(2);
  await act(() => root.unmount());
  root = createRoot(document.body.appendChild(document.createElement("main")));
  await render(null);
  await act(() => {
    vi.advanceTimersToNextFrame();
  });
  expect(hidden()).toBe(false);
  await render(true);
  expect(masks()).toHaveLength(0);
});

it("uncovers all data if the native driver interrupts the entrance", async () => {
  await render(true);
  await act(() => native.interrupt());
  expect(masks()).toHaveLength(0);
  expect(document.querySelector('[data-style*="#F4A499"]')).not.toBeNull();
});

it("selects the painted clockwise wedge, never the empty corner or the ambiguous center; nine rows remain nine choices", async () => {
  const onSelect = vi.fn();
  const ratios = Array(8).fill(0.1).concat(0.2);
  await act(() =>
    root.render(h(AnalysisPie, { animate: false, ratios, onSelect })),
  );
  const hit = document.querySelector('[data-control="analysis-pie-touch"]');
  expect(hit).not.toBeNull();
  const tap = (x: number, y: number) =>
    hit!.dispatchEvent(
      new MouseEvent("click", { bubbles: true, clientX: x, clientY: y }),
    );
  tap(81, 2); // 0°: within first sector's selected outer band
  tap(82, 0); // r > 80.85: outside the reduced selected edge, even inside the canvas.
  tap(153, 81); // 90°: third
  tap(9, 81); // 270°: eighth
  tap(53, 30); // ~331°: ninth
  tap(2, 81); // left outer band is outside the non-selected eighth slice
  tap(1, 1);
  tap(81, 81);
  expect(onSelect.mock.calls).toEqual([[0], [2], [7], [8]]);
});

it("paints a 1.8dp shared divider without enlarging the selection ink or obscuring tiny slices", async () => {
  const whiteRays = () =>
    [...document.querySelectorAll("[data-style]")]
      .map(style)
      .filter((s) => s.backgroundColor === "#FFFFFF" && s.height === 77)
      .map((s) => s.width);
  await render(false, [0.5, 0.3, 0.2]);
  expect(whiteRays()).toEqual([0.9, 0.9, 0.9, 0.9]);
  expect(
    [...document.querySelectorAll("[data-style]")]
      .map(style)
      .find((s) => s.borderRadius === 77 && s.borderColor)?.borderWidth,
  ).toBe(2.5);
  await render(false, [0.999, 0.001]);
  expect(whiteRays()).toHaveLength(2);
  for (const width of whiteRays()) {
    expect(width).toBeGreaterThan(0);
    expect(width).toBeLessThan(0.24);
  }
});

it.each([
  { ratios: [0.52, 0.28, 0.2], index: 0, angles: [0, 187.2] },
  { ratios: [0.25, 0.5001, 0.2499], index: 1, angles: [90, 270.036] },
])(
  "paints both true edges of a majority slice without its internal half-disk cut narrowing the ink ($ratios)",
  async ({ ratios, index, angles }) => {
    await act(() =>
      root.render(
        h(AnalysisPie, { animate: false, ratios, selectedIndex: index }),
      ),
    );
    const layers = [...document.querySelectorAll("[data-style]")];
    const ink = style(
      layers.find((el) => style(el).borderWidth === 2.5)!,
    ).borderColor;
    const lines = layers.filter(
      (el) => style(el).height === 77 && style(el).backgroundColor === ink,
    );
    expect(lines).toHaveLength(2);
    for (const [i, line] of lines.entries()) {
      expect(style(line).width).toBe(2.5);
      let angle = 0;
      let foundDisk = false;
      for (
        let parent = line.parentElement;
        parent?.hasAttribute("data-style");
        parent = parent.parentElement
      ) {
        const s = style(parent);
        angle += parseFloat(s.transform?.[0]?.rotate ?? "0");
        if (s.overflow === "hidden") {
          // The whole disk may trim the tip at the rim. A half-plane mask
          // between the stroke and disk would cut its width near the hub.
          expect(s.width).toBe(154);
          expect(s.borderRadius).toBe(77);
          foundDisk = true;
          break;
        }
      }
      expect(foundDisk).toBe(true);
      expect(angle).toBeCloseTo(angles[i]!);
    }
  },
);

it("outlines both real rays and arc of the selected wedge, without marking an internal half-disk seam", async () => {
  const ratios = [0.75, 0.25];
  const outlines = () =>
    [...document.querySelectorAll("[data-style]")].filter(
      (el) => style(el).borderWidth > 0 && style(el).borderRadius === 77,
    );
  await render(false, ratios);
  expect(outlines()).toHaveLength(2); // 270° is drawn by two half-disk clips.
  const rays = () => {
    const ink = style(outlines()[0]!).borderColor;
    return [...document.querySelectorAll("[data-style]")]
      .filter(
        (el) => style(el).backgroundColor === ink && style(el).height === 77,
      )
      .map((el) => {
        let angle = 0;
        for (
          let p: Element | null = el;
          p?.hasAttribute("data-style");
          p = p.parentElement
        ) {
          angle += parseFloat(style(p).transform?.[0]?.rotate ?? "0");
        }
        return angle % 360;
      });
  };
  expect(rays()).toEqual([0, 270]);
  await act(() =>
    root.render(h(AnalysisPie, { animate: false, ratios, selectedIndex: 1 })),
  );
  expect(outlines()).toHaveLength(1); // Only the last 90° arc now has a border.
  expect(rays()).toEqual([270, 0]);
  expect(style(outlines()[0]!)).toMatchObject({ width: 154, height: 154 });
  expect(native.runs).toHaveLength(0);
  await render(false, [1]);
  expect(outlines()).toHaveLength(2);
  expect(rays()).toHaveLength(0); // A 100% slice is a circle, no spoke.
  await act(() =>
    root.render(
      h(AnalysisPie, {
        animate: false,
        ratios: [0.999, 0.001],
        selectedIndex: 1,
      }),
    ),
  );
  expect(rays()[0]).toBeCloseTo(359.64);
  expect(rays()[1]).toBeCloseTo(0);
  // A 0.1% wedge at 154dp has less than 0.5dp of arc, so its outline must not swallow it.
  expect(style(outlines()[0]!).borderWidth).toBeLessThan(0.25);
});

it("fits the expanded band into a constrained 154dp canvas, and hit-tests using that measured center and radius", async () => {
  const onSelect = vi.fn();
  await act(() =>
    root.render(
      h(AnalysisPie, {
        ratios: [0.5, 0.5],
        selectedIndex: 1,
        animate: false,
        onSelect,
      }),
    ),
  );
  await act(() =>
    document
      .querySelector("[data-measurable]")!
      .dispatchEvent(
        new MouseEvent("dblclick", { bubbles: true, clientX: 154 }),
      ),
  );
  const hit = document.querySelector('[data-control="analysis-pie-touch"]')!;
  expect(style(hit.parentElement!).width).toBe(154);
  const wedges = [...document.querySelectorAll('[data-view="animated"]')].map(
    style,
  );
  expect(wedges[1].width * wedges[1].transform[0].scale).toBeCloseTo(154);
  expect(wedges[0].width * wedges[0].transform[0].scale).toBeCloseTo(
    154 / 1.05,
  );
  const tap = (x: number, y: number) =>
    hit.dispatchEvent(
      new MouseEvent("click", { bubbles: true, clientX: x, clientY: y }),
    );
  tap(2, 77);
  tap(152, 77);
  tap(140, 77);
  tap(77, 77);
  expect(onSelect.mock.calls).toEqual([[1], [0]]);
});

it("starts with the default wedge at 1.05, smoothly retargets only the changed slices, and snaps under reduced motion", async () => {
  const ratios = [0.6, 0.3, 0.1];
  const choose = (selectedIndex: number, animate: boolean) =>
    act(() => root.render(h(AnalysisPie, { selectedIndex, ratios, animate })));
  const scales = () =>
    [...document.querySelectorAll('[data-view="animated"]')]
      .map(style)
      .filter((s) => s.transform?.[0]?.scale !== undefined)
      .map((s) => s.transform[0].scale.value ?? s.transform[0].scale);
  await choose(0, true);
  expect(scales()).toEqual([1.05, 1, 1]);
  expect(native.runs.map((x) => x.duration)).toEqual([300]);
  await choose(1, true);
  expect(
    native.runs
      .slice(1)
      .map((x) => [x.toValue, x.duration, x.useNativeDriver, x.isInteraction]),
  ).toEqual([
    [1, 180, true, false],
    [1.05, 180, true, false],
  ]);
  await choose(2, true); // reverse the middle slice while still in flight
  expect(native.runs.slice(3).map((x) => x.toValue)).toEqual([1, 1.05]);
  await choose(2, false);
  await choose(1, false);
  expect(scales()).toEqual([1, 1.05, 1]);
  expect(native.runs).toHaveLength(5);
});
