'use strict';
const db = require('../db');

/**
 * Simple k-means clustering to find winning trade patterns.
 * Runs after 200+ trades and surfaces insights.
 */

function euclidean(a, b) {
  return Math.sqrt(a.reduce((s, v, i) => s + Math.pow(v - (b[i] || 0), 2), 0));
}

function kMeans(points, k = 3, maxIter = 50) {
  if (points.length < k) return null;
  let centroids = points.slice(0, k).map(p => [...p]);

  for (let iter = 0; iter < maxIter; iter++) {
    const clusters = Array.from({ length: k }, () => []);
    for (const point of points) {
      const dists = centroids.map(c => euclidean(point, c));
      const idx   = dists.indexOf(Math.min(...dists));
      clusters[idx].push(point);
    }

    const newCentroids = clusters.map(cluster => {
      if (!cluster.length) return Array(points[0].length).fill(0);
      return cluster[0].map((_, i) => cluster.reduce((s, p) => s + p[i], 0) / cluster.length);
    });

    if (JSON.stringify(newCentroids) === JSON.stringify(centroids)) break;
    centroids = newCentroids;
  }

  return centroids;
}

async function analyze() {
  if (!db.pool) return null;

  const { rows } = await db.query(
    `SELECT tc.confluence_score, tc.leverage_used, tc.position_size_pct,
            tc.hour_of_day, tc.influencer_tier, tc.ta_indicators_aligned,
            CASE WHEN tc.outcome='win' THEN 1 ELSE 0 END as won
     FROM trade_contexts tc
     WHERE tc.outcome IS NOT NULL
     ORDER BY tc.recorded_at DESC LIMIT 500`
  ).catch(() => ({ rows: [] }));

  if (rows.length < 50) return { status: 'insufficient_data', count: rows.length };

  const wins   = rows.filter(r => r.won);
  const losses = rows.filter(r => !r.won);

  // Feature vectors: [score, leverage, hour, tier, ta_count]
  const toVec = r => [
    (r.confluence_score || 65) / 100,
    (r.leverage_used || 5) / 20,
    (r.hour_of_day || 12) / 24,
    (r.influencer_tier ?? 2) / 3,
    (r.ta_indicators_aligned || 1) / 7,
  ];

  const winClusters  = wins.length  >= 3 ? kMeans(wins.map(toVec),  3) : null;
  const lossClusters = losses.length >= 3 ? kMeans(losses.map(toVec), 3) : null;

  return {
    status         : 'complete',
    total          : rows.length,
    winRate        : parseFloat((wins.length / rows.length * 100).toFixed(1)),
    winClusters,
    lossClusters,
    insights       : generateInsights(rows),
  };
}

function generateInsights(rows) {
  const insights = [];
  const wins = rows.filter(r => r.won);

  const avgWinScore  = wins.reduce((s, r) => s + (r.confluence_score || 0), 0) / (wins.length || 1);
  const avgAllScore  = rows.reduce((s, r) => s + (r.confluence_score || 0), 0) / (rows.length || 1);
  if (avgWinScore > avgAllScore + 5) {
    insights.push(`Winning trades average score ${avgWinScore.toFixed(0)} vs overall ${avgAllScore.toFixed(0)} — raise threshold`);
  }

  const bestHours = [0,1,2,13,14,15,16]; // Asia/NY open
  const sessionWins = wins.filter(r => bestHours.includes(r.hour_of_day));
  if (sessionWins.length / wins.length > 0.65) {
    insights.push('65%+ of wins occur during Asia/NY session opens');
  }

  return insights;
}

const clusterAnalyzer = { analyze };
module.exports = { clusterAnalyzer };
