"use client";

/**
 * The live receipts table. Server-renders its first window, then polls the
 * server action every 10s while the tab is visible — pausing when hidden so a
 * backgrounded tab stops hammering RPC. Rows merge by seq (never duplicated,
 * never reordered out of order), newest first.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { fetchReceipts } from "@/app/receipts/actions";
import type { ReceiptDto } from "@/lib/receipt-dto";
import { explorerAccount, explorerTx, shortHash } from "@/lib/explorer";
import { amountWithUnit, relativeAge } from "@/lib/format";
import { Pip, ScanLink } from "@/components/ui";

const POLL_MS = 10_000;
const SHOW = 50;

type Status = "live" | "error";

export default function ReceiptsBoard({
  initialRows,
  initialCount,
}: {
  initialRows: ReceiptDto[];
  initialCount: number;
}) {
  const [rows, setRows] = useState<ReceiptDto[]>(initialRows);
  const [count, setCount] = useState<number>(initialCount);
  const [status, setStatus] = useState<Status>("live");
  const [error, setError] = useState<string | null>(null);
  const countRef = useRef<number>(initialCount);

  const refresh = useCallback(async () => {
    // Anchor to the newest window: from = last known count - (SHOW - 1).
    const from = Math.max(1, countRef.current - (SHOW - 1));
    const res = await fetchReceipts(from, SHOW);
    if (!res.ok) {
      setStatus("error");
      setError(res.error);
      return;
    }
    setStatus("live");
    setError(null);
    setCount(res.count);
    countRef.current = res.count;
    setRows((prev) => {
      const bySeq = new Map<number, ReceiptDto>();
      for (const r of [...prev, ...res.rows]) bySeq.set(r.seq, r);
      return [...bySeq.values()].sort((a, b) => b.seq - a.seq).slice(0, SHOW);
    });
  }, []);

  useEffect(() => {
    countRef.current = count; // seed anchor from the server-rendered count
  }, [count]);

  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | null = null;

    const start = () => {
      if (timer) return;
      timer = setInterval(() => {
        if (document.visibilityState === "visible") void refresh();
      }, POLL_MS);
    };
    const stop = () => {
      if (timer) clearInterval(timer);
      timer = null;
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        void refresh(); // catch up the moment the tab returns
        start();
      } else {
        stop();
      }
    };

    if (document.visibilityState === "visible") start();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [refresh]);

  // A single failed poll keeps the last known rows on screen — testnet RPC
  // blips are routine and blanking a full table to say "retry" is worse than
  // data that is a poll stale. The full error panel is for when there is
  // nothing to show at all.
  if (status === "error" && rows.length === 0) {
    return (
      <div className="panel p-6">
        <p className="text-danger">receipt log unreachable</p>
        <p className="mt-2 text-xs text-muted-soft">{error}</p>
        <button type="button" className="link mt-4 text-xs" onClick={() => void refresh()}>
          retry
        </button>
      </div>
    );
  }

  if (rows.length === 0) {
    return (
      <div className="panel p-8 text-center">
        <p className="text-muted">no receipts yet</p>
        <p className="mt-2 text-xs text-muted-soft">
          be the first to hit an endpoint — <code className="text-muted">pnpm buy xlm-spot</code>
        </p>
      </div>
    );
  }

  return (
    <div className="panel p-0">
      {status === "error" ? (
        <div className="flex items-center justify-between gap-3 border-b border-danger/30 bg-danger/5 px-4 py-2 text-xs text-danger">
          <span className="inline-flex min-w-0 items-center gap-2">
            <Pip live={false} />
            <span className="truncate">
              poll failed · showing last known rows{error ? ` — ${error}` : ""}
            </span>
          </span>
          <button type="button" className="link shrink-0 text-xs" onClick={() => void refresh()}>
            retry
          </button>
        </div>
      ) : null}
      <div className="fade-right overflow-x-auto">
        <table className="w-full min-w-[720px] text-left text-xs">
        <thead>
          <tr className="border-b border-border text-muted-soft">
            <th className="label px-4 py-3 font-normal">seq</th>
            <th className="label px-4 py-3 font-normal">product</th>
            <th className="label px-4 py-3 text-right font-normal">amount</th>
            <th className="label px-4 py-3 font-normal">payer</th>
            <th className="label px-4 py-3 font-normal">settlement tx</th>
            <th className="label px-4 py-3 text-right font-normal">age</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.seq} className="receipt-row border-b border-rule last:border-0">
              <td className="px-4 py-2.5 font-medium text-violet tabular-nums">
                {String(row.seq).padStart(4, "0")}
              </td>
              <td className="px-4 py-2.5">
                <span className="inline-flex items-center gap-2">
                  <span className="pip pip-live" aria-hidden />
                  {row.product}
                </span>
              </td>
              <td className="px-4 py-2.5 text-right tabular-nums">
                {amountWithUnit(row.amount, row.asset)}
              </td>
              <td className="px-4 py-2.5">
                <ScanLink href={explorerAccount(row.payer)}>{shortHash(row.payer, 4, 4)}</ScanLink>
              </td>
              <td className="px-4 py-2.5">
                <ScanLink href={explorerTx(row.txHash)}>{shortHash(row.txHash, 8, 6)}</ScanLink>
              </td>
              <td className="px-4 py-2.5 text-right text-muted-soft tabular-nums">
                {relativeAge(row.timestamp)}
              </td>
            </tr>
          ))}
        </tbody>
        </table>
      </div>
      <div className="flex items-center justify-between border-t border-border px-4 py-2.5 text-[0.7rem] text-muted-soft">
        <span className="inline-flex items-center gap-2">
          <Pip live={status === "live"} />
          {status === "live"
            ? `polling every ${POLL_MS / 1000}s · seq is gapless on-chain`
            : "reconnecting…"}
        </span>
        <span>{rows.length} shown</span>
      </div>
    </div>
  );
}
