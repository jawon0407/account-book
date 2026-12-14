import "expo";
import { AppRegistry } from "react-native";
import { requireOptionalNativeModule } from "expo";
import { createRuntime } from "./src/app-runtime";
import "expo-router/entry";

AppRegistry.registerHeadlessTask("AccountBookBillAuthority", () => async ({nonce, ...scope}) => {
  let verdict="unavailable";
  try { verdict=await createRuntime().manager.verifyReminderAuthority(scope); }
  finally { requireOptionalNativeModule("AccountBookNotificationAccess")?.finishBillAuthority?.(nonce,verdict); }
});
