"""Local CPU only. Receives one frozen synthetic prompt, never a fixture or a key."""
import json
import sys
import time
from importlib.metadata import version

import litert_lm


def main():
    if version("litert-lm-api") != "0.20.0":
        raise RuntimeError("Requires pinned LiteRT-LM API 0.20.0")
    if len(sys.argv) != 3:
        raise RuntimeError("Expected model path and local cache directory")
    frame = json.loads(sys.stdin.buffer.read().decode("utf-8"))
    prompt = frame["prompt"]
    if not isinstance(prompt, str) or len(prompt) > 4096 or not prompt:
        raise RuntimeError("Invalid synthetic prompt")
    start = time.monotonic()
    with litert_lm.Engine(sys.argv[1], backend=litert_lm.Backend.CPU(),
                          max_num_tokens=512, cache_dir=sys.argv[2]) as engine:
        with engine.create_conversation(automatic_tool_calling=False) as chat:
            response = chat.send_message(prompt)
    # Match Android: never reconstruct a plausible quote by dropping non-text parts.
    parts = response["content"]
    if not isinstance(parts, list) or not parts or any(part["type"] != "text" for part in parts):
        raise ValueError("Expected only text evidence")
    text = "".join(part["text"] for part in parts)
    payload = {"text": text, "runtime": version("litert-lm-api"), "elapsedMs": round((time.monotonic()-start)*1000)}
    sys.stdout.write("PROBE_RESULT " + json.dumps(payload,ensure_ascii=True) + "\n")
    sys.stdout.flush()


if __name__ == "__main__":
    main()
