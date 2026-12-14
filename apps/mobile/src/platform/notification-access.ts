import { requireOptionalNativeModule } from "expo";
import type { BackgroundNativePort } from "../collector/background-runtime";
import { createAndroidCapture, type NativeCapture } from "../collector/android-capture";
import {
  createAndroidNotificationAccess,
  type NativePort,
} from "../collector/android-notification-access";

// Expo를 순수 상태 모델과 분리한다. 예전 APK에는 이 모듈이 없으므로 안전한 미지원 상태로 시작한다.
export const androidNotificationAccess = createAndroidNotificationAccess(
  requireOptionalNativeModule<NativePort>("AccountBookNotificationAccess"),
);
export const androidCapture = createAndroidCapture(
  requireOptionalNativeModule<NativeCapture>("AccountBookNotificationAccess"),
);
const backgroundModule = requireOptionalNativeModule<BackgroundNativePort>("AccountBookNotificationAccess");
/** 네이티브 debug 빌드에서 명시적으로 켠 경우만 새 경로를 선택한다. JS 환경변수로 활성화하지 않는다. */
export const androidBackgroundCapture = backgroundModule?.backgroundCaptureEnabled === true ? backgroundModule : null;
