import assert from "node:assert/strict";
import test from "node:test";
import { contentFindings } from "./rules.mjs";

test("rejects private references, machine paths, and attribution", () => {
  const input = [
    ["registry", "internal"].join("-"),
    ["", "Volumes", "scratch"].join("/"),
    [100, 72, 10, 1].join("."),
    ["storage", "internal"].join("."),
    ["Co", "Authored", "By"].join("-") + ": example",
  ].join("\n");
  assert.deepEqual(
    contentFindings(input, { commit: true }).map(({ rule }) => rule),
    [
      "private repository",
      "local machine path",
      "private IP address",
      "internal hostname",
      "agent attribution",
    ],
  );
});

test("refuses a key and a token without emitting their content", () => {
  const key = ["-----BEGIN", "PRIVATE KEY-----"].join(" ");
  const token = ["eyJ" + "a".repeat(20), "b".repeat(20), "z".repeat(24)].join(
    ".",
  );
  const findings = contentFindings([key, token].join("\n"));
  assert.deepEqual(findings, [
    { line: 1, rule: "private key" },
    { line: 2, rule: "credential token" },
  ]);
});

test("accepts public package references, mock money, and loopback URLs", () => {
  assert.deepEqual(
    contentFindings("@registrystack/client\n300100.00\nhttp://127.0.0.1:8008/"),
    [],
  );
});
