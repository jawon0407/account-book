package com.accountbook.syntheticprobe;
public class ProbeGateTest {
    public static void main(String[] args) {
        if (!ProbeGate.eligible(true, false, false, true, 10, 11)) throw new AssertionError("valid run");
        if (ProbeGate.eligible(false, false, false, true, 10, 11)) throw new AssertionError("no model");
        if (ProbeGate.eligible(true, true, false, true, 10, 11)) throw new AssertionError("USB");
        if (ProbeGate.eligible(true, false, true, true, 10, 11)) throw new AssertionError("foreground");
        if (ProbeGate.eligible(true, false, false, false, 10, 11)) throw new AssertionError("cancelled");
        if (ProbeGate.eligible(true, false, false, true, 11, 11)) throw new AssertionError("expired");
        System.out.println("6 synthetic execution gate checks passed");
    }
}
