"""Wait for the data plane after a manual kubectl change in notebook 07."""
import sys
import time

from dashboard.server import SOLUTIONS, probe


def wait_for_response(key, expected):
    host, path, version, size, *_ = SOLUTIONS[key]
    body = b"x" * size if size else None
    deadline = time.monotonic() + 30
    while time.monotonic() < deadline:
        time.sleep(0.7)
        reply = probe("envoy", path, version, body, host, False)
        if reply.get("code") == expected:
            return
    observed = reply.get("error") or reply.get("code")
    raise RuntimeError(f"Expected {expected}, got {observed}. Inspect the policy and run the rollback cell.")


if __name__ == "__main__":
    wait_for_response(*sys.argv[1:])
