/**
 * Pure runtime & build-time hydrator for compact Unified GATE GA overlay records
 * (`public/data/ga/all-branches-search-index.json`).
 *
 * Kept dependency-free so both Node pipeline scripts and browser bundles share
 * one canonical record reconstruction path without inflating bundle budgets.
 */

export const SPECIAL_APTITUDE_ONLY_SLUGS = Object.freeze(new Set([
  "english",
  "quant",
  "mathematics",
  "math",
  "maths",
  "reasoning",
]));

export const CANONICAL_GA_SUBTOPIC_LABELS = Object.freeze({
  "analytical-aptitude": "Analytical Aptitude",
  "quantitative-aptitude": "Quantitative Aptitude",
  "spatial-aptitude": "Spatial Aptitude",
  "verbal-aptitude": "Verbal Aptitude",
});

export const CANONICAL_GA_SUBTOPIC_SLUGS = Object.freeze(
  new Set(Object.keys(CANONICAL_GA_SUBTOPIC_LABELS))
);

const GA_LEAF_TOPIC_OVERRIDES = Object.freeze({
  "logical-reasoning": "analytical-aptitude",
  "most-appropriate-word": "verbal-aptitude",
  "passage-reading": "verbal-aptitude",
  "image-rotation": "spatial-aptitude",
  grouping: "spatial-aptitude",
  "data-interpretation": "quantitative-aptitude",
  logarithms: "quantitative-aptitude",
  geometry: "quantitative-aptitude",
  "ratio-proportion": "quantitative-aptitude",
  combinatory: "quantitative-aptitude",
  functions: "quantitative-aptitude",
});

export function canonicalizeGaSubtopicSlug(slug, gaSubtopicToTopicMap = null) {
  const cleanSlug = String(slug || "").trim().toLowerCase();
  if (!cleanSlug || SPECIAL_APTITUDE_ONLY_SLUGS.has(cleanSlug)) return null;
  if (CANONICAL_GA_SUBTOPIC_SLUGS.has(cleanSlug)) return cleanSlug;
  if (GA_LEAF_TOPIC_OVERRIDES[cleanSlug]) return GA_LEAF_TOPIC_OVERRIDES[cleanSlug];
  if (gaSubtopicToTopicMap) {
    const mapped = gaSubtopicToTopicMap instanceof Map
      ? gaSubtopicToTopicMap.get(cleanSlug)
      : gaSubtopicToTopicMap[cleanSlug];
    const topicSlug = typeof mapped === "string" ? mapped : mapped?.topicSlug;
    if (topicSlug && CANONICAL_GA_SUBTOPIC_SLUGS.has(topicSlug)) {
      return topicSlug;
    }
  }
  return null;
}

function extractCanonicalPaperKey(track, year, setVal, isAdd, number, title = "") {
  const tr = String(track || "").trim().toLowerCase();
  const yr = Number(year || 0);
  const num = Number(number || 0);
  if (!tr || !yr || !num) return "";
  if (tr === "cse" && isAdd) {
    const prefix = String(title || "").split("|")[0].trim();
    let branch = "cse_add";
    if (/\b(ECE|EC|Electronics)\b/i.test(prefix)) branch = "ec";
    else if (/\b(EE|Electrical)\b/i.test(prefix)) branch = "ee";
    else if (/\b(ME|Mechanical)\b/i.test(prefix)) branch = "me";
    else if (/\b(CE|Civil)\b/i.test(prefix)) branch = "ce";
    else if (/\b(DS\s*&\s*AI|DA)\b/i.test(prefix)) branch = "da";
    else if (/\b(CSE|CS)\b/i.test(prefix)) branch = "cse";
    const setMatch = String(title || "").match(/\bSet\s*(\d+)/i);
    const s = setMatch ? Number(setMatch[1]) : 1;
    return `${branch}:${yr}:s${s}:q${num}`;
  }
  const s = tr === "da" ? 1 : (Number.isFinite(Number(setVal)) && Number(setVal) > 0 ? Number(setVal) : 1);
  return `${tr}:${yr}:s${s}:q${num}`;
}

/**
 * Return only genuinely distinct *other* official exam papers in which a GA
 * question also appeared, excluding the question's own paper and mirror copies
 * of the same branch exam (e.g. CSE Additional archive "ECE 2024 Q2" vs "EC 2024 Q2").
 */
export function getDistinctOtherSourcePapers(question) {
  const papers = Array.isArray(question?.source_papers) ? question.source_papers : [];
  if (papers.length <= 1) return [];

  const canonicalUid = String(question?.question_uid || question?.uid || "").trim();
  const legacyUid = String(question?.legacy_uid || "").trim();
  const isAdd = String(question?.yearSetIdentity || "").endsWith(":additional")
    || String(question?.yearSetKey || "").includes("additional");
  const primaryPaperKey = extractCanonicalPaperKey(
    question?.source_track || question?.track,
    question?.year,
    question?.set,
    isAdd,
    question?.number,
    question?.title,
  );
  const seenKeys = new Set(primaryPaperKey ? [primaryPaperKey] : []);
  const seenLabels = new Set();

  const primaryEntry = papers.find((sp) => sp?.uid && sp.uid === canonicalUid) || papers[0];
  if (!primaryPaperKey && primaryEntry?.label) {
    seenLabels.add(String(primaryEntry.label).trim().toLowerCase());
  }

  const others = [];
  for (const sp of papers) {
    if (!sp) continue;
    const spUid = String(sp.uid || "").trim();
    if (canonicalUid && spUid && spUid === canonicalUid) continue;
    if (legacyUid && spUid && spUid === legacyUid) continue;

    const spLabel = String(sp.label || "").trim();
    const spIsAdd = sp.yearSetIdentity
      ? String(sp.yearSetIdentity).endsWith(":additional")
      : (sp.track === "cse" && sp.set == null);
    const spKey = extractCanonicalPaperKey(
      sp.track,
      sp.year,
      sp.set,
      spIsAdd,
      sp.number,
      sp.title || (spLabel ? `GATE ${spLabel}` : ""),
    );

    if (spKey) {
      if (seenKeys.has(spKey)) continue;
      seenKeys.add(spKey);
    } else {
      const normLabel = spLabel.toLowerCase();
      if (!normLabel || seenLabels.has(normLabel)) continue;
      seenLabels.add(normLabel);
    }
    others.push(sp);
  }
  return others;
}

export function formatSourcePaperLabel(track, year, setOrAdd, title = "", gaNumber = 1) {
  const isAdd = setOrAdd === "add";
  if (track === "cse" && isAdd) {
    const prefix = String(title || "").split("|")[0].trim().replace(/^GATE\s+/i, "");
    return prefix ? `${prefix} · GA Q${gaNumber}` : `CSE Add. ${year} · GA Q${gaNumber}`;
  }
  const upperTrack = String(track || "").toUpperCase();
  const setNum = Number.isFinite(Number(setOrAdd)) ? Number(setOrAdd) : 0;
  if (setNum > 1 || (track === "cse" && setNum === 1)) {
    return `${upperTrack} ${year} Set ${setNum} · GA Q${gaNumber}`;
  }
  return `${upperTrack} ${year} · GA Q${gaNumber}`;
}

export function buildYearSetMeta(track, year, setVal, isAdd) {
  if (isAdd) {
    return {
      yearSetKey: `${year}-additional`,
      yearSetIdentity: `cse:${year}:additional`,
      yearSetLabel: `${year} Additional Questions`,
    };
  }
  if (track === "da") {
    return {
      yearSetKey: `${year}-s1`,
      yearSetIdentity: `da:${year}:set-1`,
      yearSetLabel: `GATE DA ${year}`,
    };
  }
  if (track === "cse") {
    const s = Number.isFinite(Number(setVal)) ? Number(setVal) : 0;
    return {
      yearSetKey: `${year}-s${s}`,
      yearSetIdentity: `cse:${year}:set-${s}`,
      yearSetLabel: s > 0 ? `${year} Set ${s}` : `${year}`,
    };
  }
  const s = Number.isFinite(Number(setVal)) && Number(setVal) > 0 ? Number(setVal) : 1;
  return {
    yearSetKey: `${track}-${year}-s${s}`,
    yearSetIdentity: `${track}:${year}:set-${s}`,
    yearSetLabel: `${year} Set ${s}`,
  };
}

export function defaultDetailShardKey(track, year, setVal, isAdd) {
  if (track === "da") return String(year);
  if (track === "cse") return isAdd ? `${year}-additional` : `${year}-s${setVal ?? 0}`;
  return `${track}-${year}-s${setVal ?? 1}`;
}

export function defaultDetailSource(track) {
  if (track === "da") return "da-shard";
  if (track === "cse") return "cse-shard";
  return "branch-shard";
}

export function deriveStandardLegacyPpUid(track, year, setVal, gaNumber) {
  if (!["ec", "ee", "me", "ce"].includes(track)) return null;
  const setSuffix = Number(setVal) > 1 ? `-s${Number(setVal)}` : "";
  return `pp:${track}:${year}:q${55 + gaNumber}${setSuffix}`;
}

export function hydrateGaOverlayRecord(rawEntry, subtopicCatalog = []) {
  const uid = String(rawEntry?.uid || "").trim();
  const track = String(rawEntry?.tr || "cse").trim().toLowerCase();
  const year = Number(rawEntry?.y || 0);
  const isAdd = Boolean(rawEntry?.add);
  const setVal = isAdd ? null : (track === "da" ? 1 : (rawEntry?.s !== undefined ? rawEntry.s : 1));
  const number = Number(rawEntry?.n || 1);
  const title = String(rawEntry?.t || "").trim();
  const stemText = String(rawEntry?.q || "").trim();

  const { yearSetKey, yearSetIdentity, yearSetLabel } = buildYearSetMeta(track, year, setVal, isAdd);
  const effectiveYearSetKey = rawEntry?.ysk || yearSetKey;
  const effectiveYearSetIdentity = rawEntry?.ys || yearSetIdentity;

  const sourceTracks = Array.isArray(rawEntry?.trs) && rawEntry.trs.length > 0
    ? rawEntry.trs
    : [track];

  const aliasUids = Array.isArray(rawEntry?.au) && rawEntry.au.length > 0
    ? rawEntry.au
    : [uid];

  const rawPapers = Array.isArray(rawEntry?.sp) && rawEntry.sp.length > 0
    ? rawEntry.sp
    : [[track, year, isAdd ? "add" : (setVal ?? 0), number, uid, title]];

  const sourcePapers = rawPapers.map((tuple) => {
    const [pTrack, pYear, pSetOrAdd, pNum, pUid, pTitle] = tuple;
    const pIsAdd = pSetOrAdd === "add";
    const pSet = pIsAdd ? null : Number(pSetOrAdd);
    const pMeta = buildYearSetMeta(pTrack, pYear, pSet, pIsAdd);
    return {
      track: pTrack,
      year: Number(pYear),
      set: pSet,
      yearSetIdentity: pMeta.yearSetIdentity,
      uid: pUid || uid,
      number: Number(pNum || 1),
      label: formatSourcePaperLabel(pTrack, pYear, pSetOrAdd, pTitle || title, Number(pNum || 1)),
    };
  });

  const aliasStreams = { ...(rawEntry?.as || {}) };
  for (const sp of sourcePapers) {
    const stream = sp.track === "da" ? "da" : "standard";
    if (!aliasStreams[sp.uid]) {
      aliasStreams[sp.uid] = stream;
    } else if (aliasStreams[sp.uid] !== stream) {
      aliasStreams[sp.uid] = "both";
    }
  }

  const subtopics = (Array.isArray(rawEntry?.sub) ? rawEntry.sub : [])
    .map((idx) => {
      const pair = subtopicCatalog[idx];
      return pair && !SPECIAL_APTITUDE_ONLY_SLUGS.has(pair[0])
        ? { slug: pair[0], label: pair[1] }
        : null;
    })
    .filter(Boolean);

  const preview = stemText.length > 200 ? `${stemText.slice(0, 197).trimEnd()}…` : stemText;
  const detailSource = rawEntry?.ds || defaultDetailSource(track);
  const detailShardKey = rawEntry?.dk || defaultDetailShardKey(track, year, setVal, isAdd);
  const legacyUid = rawEntry?.lu || deriveStandardLegacyPpUid(track, year, setVal, number);
  const searchText = [
    title,
    stemText,
    yearSetLabel,
    ...subtopics.map((s) => s.label),
    ...sourcePapers.map((sp) => sp.label),
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();

  return {
    question_uid: uid,
    uid,
    id: uid,
    ...(legacyUid ? { legacy_uid: legacyUid } : {}),
    group_key: rawEntry?.gk || `ga:single:${year}:${uid}`,
    alias_uids: aliasUids,
    alias_streams: aliasStreams,
    source_track: track,
    track,
    source_tracks: sourceTracks,
    source_papers: sourcePapers,
    subject: "General Aptitude",
    subjectSlug: "ga",
    subjectLabel: "General Aptitude",
    sourceSubjectSlug: rawEntry?.ss || "ga",
    subtopics,
    taxonomy: {
      primary: {
        subjectSlug: "ga",
        subjectLabel: "General Aptitude",
        ...(subtopics[0] ? { subtopicSlug: subtopics[0].slug, subtopicLabel: subtopics[0].label } : {}),
      },
      secondary: [],
      conceptTags: subtopics.map((s) => s.slug),
    },
    type: rawEntry?.tp || "MCQ",
    marks: rawEntry?.mk ?? 1,
    year,
    set: setVal,
    yearSetKey: effectiveYearSetKey,
    yearSetIdentity: effectiveYearSetIdentity,
    yearSetLabel,
    number,
    title,
    preview,
    searchText,
    detailSource,
    detailShardKey,
    _isGaOverlay: true,
  };
}

