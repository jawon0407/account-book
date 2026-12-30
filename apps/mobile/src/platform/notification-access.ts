import { requireOptionalNativeModule } from "expo";
import type { BackgroundNativePort } from "../collector/background-runtime";
import { createAndroidCapture, type NativeCapture } from "../collector/android-capture";
import {
  createAndroidNotificationAccess,
  type NativePort,
} from "../collector/android-notification-access";

type AndroidModule = NativePort & NativeCapture & BackgroundNativePort & {
  liveCaptureEnabled?: boolean;
};
const native = requireOptionalNativeModule<AndroidModule>("AccountBookNotificationAccess");
// 상태 확인·철회는 판독이 꺼진 빌드에서도 가능하다. 누락되거나 충돌하는 모드는 열지 않는다.
export const androidNotificationAccess = createAndroidNotificationAccess(native);
const synthetic = native?.syntheticCaptureOnly === true && native.liveCaptureEnabled === false;
const pilot = native?.syntheticCaptureOnly === false && native.liveCaptureEnabled === true;
export const androidCapture = synthetic && native.backgroundCaptureEnabled === false
  ? createAndroidCapture(native) : null;
export const androidBackgroundCapture = native?.backgroundCaptureEnabled === true && (synthetic || pilot)
  ? native : null;
