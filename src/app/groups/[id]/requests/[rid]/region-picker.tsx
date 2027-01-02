"use client";

import { useEffect, useState, useTransition } from "react";
import { SkeletonBlock } from "@/components/ui-skeleton";
import { DONG_ATTRIBUTION, dongList, findDong, sggList, sidoList, type DongTree } from "@/lib/dongs";
import type { Region } from "@/lib/regions";
import { searchStationsAction } from "../actions";

const field =
  "min-h-[44px] w-full rounded-lg border border-border-strong bg-surface px-3 py-2 text-sm text-ink-primary";
const tabOn = "btn-primary font-semibold";
const tabOff = "text-ink-secondary hover:text-ink-primary";

/** 출발 지역 고르기. 기본은 지하철역 검색이고, '동네로 찾기'에서는 시·도 → 시·군·구 → 행정동을 차례로 고른다. */
export function RegionPicker({ onPick }: { onPick: (r: Region) => void }) {
  const [mode, setMode] = useState<"station" | "dong">("station");

  // 지하철역 검색
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Region[] | null>(null);
  const [searchError, setSearchError] = useState("");
  const [searching, startSearch] = useTransition();

  function search() {
    if (query.trim().length < 1) {
      setSearchError("역 이름을 입력해 주세요.");
      setResults(null);
      return;
    }
    setSearchError("");
    startSearch(async () => {
      const r = await searchStationsAction(query);
      setResults(r.regions);
      setSearchError(r.error ?? "");
    });
  }

  // 행정동 선택. 목록(약 100KB)은 이 탭을 열 때 처음 불러온다.
  const [tree, setTree] = useState<DongTree | null>(null);
  const [sido, setSido] = useState("");
  const [sgg, setSgg] = useState("");
  useEffect(() => {
    if (mode !== "dong" || tree) return;
    let alive = true;
    import("@/lib/data/dongs.json").then((m) => {
      if (alive) setTree(m.default as unknown as DongTree);
    });
    return () => {
      alive = false;
    };
  }, [mode, tree]);

  return (
    <div>
      <div
        role="tablist"
        className="mb-3 grid grid-cols-2 gap-1 rounded-lg border border-border-subtle bg-surface-subtle p-1 text-sm"
      >
        <button
          type="button"
          role="tab"
          aria-selected={mode === "station"}
          onClick={() => setMode("station")}
          className={`min-h-[44px] rounded-md py-2 ${mode === "station" ? tabOn : tabOff}`}
        >
          지하철역
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === "dong"}
          onClick={() => setMode("dong")}
          className={`min-h-[44px] rounded-md py-2 ${mode === "dong" ? tabOn : tabOff}`}
        >
          동네로 찾기
        </button>
      </div>

      {mode === "station" && (
        <>
          <div className="flex gap-2">
            <input
              id="region_query"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  search();
                }
              }}
              placeholder="가까운 지하철역 이름 (예: 홍대입구)"
              className={field}
            />
            <button
              type="button"
              onClick={search}
              disabled={searching}
              className="btn-secondary min-h-[44px] shrink-0 rounded-lg px-4 py-2 text-sm font-semibold disabled:opacity-60"
            >
              {searching ? "찾는 중…" : "검색"}
            </button>
          </div>
          {searchError && (
            <p role="alert" className="mt-1.5 text-sm font-medium text-danger">
              {searchError}
            </p>
          )}
          {results && results.length === 0 && !searchError && (
            <p className="mt-1.5 text-sm text-ink-muted">검색 결과가 없어요. 다른 이름으로 찾아 보세요.</p>
          )}
          {results && results.length > 0 && (
            <ul className="mt-2 flex flex-col gap-1.5">
              {results.map((r) => (
                <li key={r.label}>
                  <button
                    type="button"
                    onClick={() => onPick(r)}
                    className="min-h-[44px] w-full rounded-lg border border-border-subtle bg-surface px-3.5 py-2 text-left text-sm text-ink-primary transition-colors hover:border-border-strong hover:bg-surface-subtle"
                  >
                    {r.label}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      {mode === "dong" && (
        <div className="flex flex-col gap-2">
          {!tree && (
            <div role="status" aria-label="행정동 목록을 불러오는 중이에요" className="flex flex-col gap-2">
              <span className="sr-only">행정동 목록을 불러오는 중이에요</span>
              <SkeletonBlock className="h-11 w-full rounded-lg" />
              <SkeletonBlock className="h-11 w-full rounded-lg" />
            </div>
          )}
          {tree && (
            <>
              <select
                aria-label="시·도"
                value={sido}
                onChange={(e) => {
                  setSido(e.target.value);
                  setSgg("");
                }}
                className={field}
              >
                <option value="">시·도</option>
                {sidoList(tree).map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
              <select
                aria-label="시·군·구"
                value={sgg}
                disabled={!sido}
                onChange={(e) => setSgg(e.target.value)}
                className={`${field} disabled:opacity-50`}
              >
                <option value="">시·군·구</option>
                {sido && sggList(tree, sido).map((g) => (
                  <option key={g} value={g}>{g}</option>
                ))}
              </select>
              <select
                aria-label="행정동"
                value=""
                disabled={!sgg}
                onChange={(e) => {
                  const r = findDong(tree, sido, sgg, e.target.value);
                  if (r) onPick(r);
                }}
                className={`${field} disabled:opacity-50`}
              >
                <option value="">행정동</option>
                {sido && sgg && dongList(tree, sido, sgg).map((d) => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </select>
              <p className="text-xs text-ink-muted">행정동은 주민센터 기준 동 이름이에요.</p>
              <p className="text-xs text-ink-muted">
                {DONG_ATTRIBUTION.text}{" "}
                {DONG_ATTRIBUTION.links.map((l, i) => (
                  <span key={l.href}>
                    {i > 0 && " · "}
                    <a
                      href={l.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="underline underline-offset-2 hover:text-ink-primary"
                    >
                      {l.label}
                    </a>
                  </span>
                ))}
              </p>
            </>
          )}
        </div>
      )}
    </div>
  );
}
