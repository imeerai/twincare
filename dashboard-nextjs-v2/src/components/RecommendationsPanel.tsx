"use client";

import { useState } from "react";
import type { AnalysisResult } from "@/lib/types";
import { parseRecommendation } from "@/lib/format";
import { Pager } from "./ui";
import styles from "./dashboard.module.css";

export default function RecommendationsPanel({ analysis, pageSize }: { analysis: AnalysisResult | null; /** Show this many at a time and page through the rest. */ pageSize?: number }) {
  const [page, setPage] = useState(0);
  const recommendations = analysis?.recommendations ?? [];
  const size = pageSize ?? Math.max(1, recommendations.length);
  const pages = Math.max(1, Math.ceil(recommendations.length / size));
  const cur = Math.min(page, pages - 1);

  return (
    <section className={styles.panel}>
      <div className={styles.panelHead}>
        <h2>Recommendations</h2>
        <p className={styles.panelHint}>From the analysis engine</p>
      </div>

      {!analysis ? (
        <p className={styles.emptyNote}>Waiting for data…</p>
      ) : recommendations.length === 0 ? (
        <p className={styles.emptyNote}>No action needed. Every metric is in its optimal band.</p>
      ) : (
        <ul className={styles.recoList}>
          {recommendations.slice(cur * size, cur * size + size).map((raw, i) => {
            const { field, text } = parseRecommendation(raw);
            return (
              <li key={i} className={styles.recoItem}>
                {field && <span className={styles.recoTag}>{field}</span>}
                <span>{text}</span>
              </li>
            );
          })}
        </ul>
      )}
      <Pager page={cur} pages={pages} onPage={setPage} />
    </section>
  );
}
