package com.accountbook.syntheticprobe;
final class ProbeGate {
    static boolean eligible(boolean modelPresent, boolean wired, boolean visible, boolean current, long now, long deadline) {
        return modelPresent && !wired && !visible && current && now < deadline;
    }
}
