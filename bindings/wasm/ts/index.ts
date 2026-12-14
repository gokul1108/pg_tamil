// @pg-tamil/wasm: typed API over the wasm-pack build in ../pkg (C12).
//
// Every function returns the C12 envelope and never throws, for any JS
// string input, lone surrogates included. Spans are UTF-16 code units into
// the text the caller passed in.

import wasm from '../pkg/pg_tamil_wasm.js';

export type Result<T> = { ok: true; value: T } | { ok: false; error: { code: string; [k: string]: unknown } };
export type JsonSpan = { start: number; end: number; unit: 'utf16' };
export type Token = { text: string; script: string; span: JsonSpan };

/** The rules version this build implements (C1). */
export const RULES_VERSION: number = wasm.rulesVersion();

/** SHA-256 of the rules bundle (C13): "" until T3.4 adds the bundle. */
export const BUNDLE_SHA256: string = wasm.bundleSha256();

/** C2 search normalization of `text` under rules `version`. */
export function normalize(text: string, version: number): Result<string> {
  return wasm.normalize(text, version) as Result<string>;
}

/** C3 letters of already-normalized `text`: the texts of its `Letter` units. */
export function letters(text: string): Result<string[]> {
  return wasm.letters(text) as Result<string[]>;
}

/** C4 tokens of `text`, with UTF-16 spans into `text` itself. */
export function tokenize(text: string, version: number): Result<Token[]> {
  return wasm.tokenize(text, version) as Result<Token[]>;
}
