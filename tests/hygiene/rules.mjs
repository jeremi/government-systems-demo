const privateRepositories =
  /\b(?:registry-(?:app-kit|studio|internal)|tender[-]pilot)\b/i;
const internalAddress =
  /\b(?:100\.\d{1,3}\.\d{1,3}\.\d{1,3}|10\.77\.\d{1,3}\.\d{1,3})\b/;
const localPath = /(?:\/(?:Users|Volumes)\/|\/home\/ubuntu(?:\/|\b))/;
const internalHost =
  /\b[a-z0-9][a-z0-9.-]+\.(?:internal|local|lan|corp)(?=[:/\s"'\x60]|$)/i;
const privateKey =
  /-----BEGIN [A-Z0-9 -]*PRIVATE KEY-----|"(?:d|privateKey)"\s*:\s*"[a-zA-Z0-9_-]{40,}"/;
const token =
  /\beyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{20,}\b|\b(?:gh[pousr]_[a-zA-Z0-9]{30,}|npm_[a-zA-Z0-9]{30,}|sk_live_[a-zA-Z0-9]{20,})\b/;
const password =
  /(?:[\w-]*password|[\w-]*secret)\s*[:=]\s*["'][A-Za-z0-9_+/=@.-]{12,}["']|postgres(?:ql)?:\/\/[^\s:"'\/]+:[^\s"'@\/]+@/i;
const bearer = /\bBearer\s+[A-Za-z0-9_-]{16,}\b/;
const attribution =
  /^(?:co-authored-by|claude-session|agent|generated-by|assisted-by|codex|gemini)\s*:|^signed-off-by:\s*(?:claude|codex|gemini)\b/i;

export function contentFindings(
  content,
  { vendorTest = false, commit = false } = {},
) {
  const lines = content.split(/\r?\n/);
  const rules = [
    ["private repository", privateRepositories],
    ["private IP address", internalAddress],
    ["local machine path", localPath],
    ["internal hostname", internalHost],
    ["private key", privateKey],
    ["credential token", token],
    ["static password or secret", password],
    ["static bearer token", bearer],
    ...(commit ? [["agent attribution", attribution]] : []),
  ];
  return lines.flatMap((line, index) =>
    rules
      .filter(([name, pattern]) => {
        // The upstream simulator's in-process tests use named synthetic tokens.
        if (
          vendorTest &&
          name === "static bearer token" &&
          /\bBearer (?:synthetic-(?:rotated-)?(?:p2g-|service-)?token|invalid-synthetic-token)\b/.test(
            line,
          )
        )
          return false;
        return pattern.test(line);
      })
      .map(([rule]) => ({ rule, line: index + 1 })),
  );
}
