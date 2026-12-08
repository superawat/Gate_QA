export type ProgressStream = 'standard' | 'da' | 'isro' | 'ugcnet' | 'aptitude' | 'both';
export type ConcreteProgressStream = Exclude<ProgressStream, 'both'>;

export interface AliasProgressTarget {
  uid: string;
  stream: ProgressStream;
}

export interface ResolvedAliasGroup {
  requestedId: string;
  canonicalUid: string;
  canonicalStream: ConcreteProgressStream;
  aliasUids: string[];
  targets: AliasProgressTarget[];
}

export interface ResolveAliasOptions {
  lookupQuestion?: ((uid: string) => any) | null;
  getTrackingId?: ((question: any) => string) | null;
  isIsro?: ((target: any) => boolean) | null;
  isUgcnet?: ((target: any) => boolean) | null;
  isDa?: ((target: any) => boolean) | null;
  isAptitudeId?: ((uid: string) => boolean) | null;
  canMergeAptitude?: boolean;
}

const clean = (value: unknown): string => String(value ?? '').trim();

const defaultIsDaUid = (uid: string): boolean => {
  const lower = uid.toLowerCase();
  return uid.startsWith('da:') || uid.startsWith('go_da:') || lower.startsWith('gateda-');
};

const defaultIsIsroUid = (uid: string): boolean => uid.startsWith('isro:');

const defaultIsUgcnetUid = (uid: string): boolean => uid.startsWith('ugcnet:');

const defaultIsAptitudeUid = (uid: string): boolean => uid.toUpperCase().startsWith('APT-');

const pushUnique = (list: string[], seen: Set<string>, candidate: unknown): void => {
  const value = clean(candidate);
  if (!value || seen.has(value)) return;
  seen.add(value);
  list.push(value);
};

const collectUidsFromObject = (
  question: any,
  list: string[],
  seen: Set<string>,
  getTrackingId?: ((q: any) => string) | null
): void => {
  if (!question || typeof question !== 'object') return;
  if (getTrackingId) {
    pushUnique(list, seen, getTrackingId(question));
  }
  pushUnique(list, seen, question.question_uid);
  pushUnique(list, seen, question.uid);
  pushUnique(list, seen, question.id);
  pushUnique(list, seen, question.legacy_uid);
  if (Array.isArray(question.alias_uids)) {
    for (const aliasUid of question.alias_uids) {
      pushUnique(list, seen, aliasUid);
    }
  }
  if (Array.isArray(question.source_papers)) {
    for (const sp of question.source_papers) {
      pushUnique(list, seen, sp?.uid);
    }
  }
};

export const collectQuestionAliasUids = (
  questionOrId: any,
  lookupQuestion?: ((uid: string) => any) | null,
  getTrackingId?: ((q: any) => string) | null
): string[] => {
  if (!questionOrId) return [];
  const requestedId =
    typeof questionOrId === 'string'
      ? clean(questionOrId)
      : (getTrackingId ? clean(getTrackingId(questionOrId)) : clean(questionOrId.question_uid || questionOrId.uid || questionOrId.id));

  const candidateFromLookup = requestedId && lookupQuestion
    ? lookupQuestion(requestedId)
    : null;
  const candidateByUid =
    typeof questionOrId === 'object' && questionOrId?.question_uid && lookupQuestion
      ? lookupQuestion(clean(questionOrId.question_uid))
      : null;

  const list: string[] = [];
  const seen = new Set<string>();

  if (candidateFromLookup) collectUidsFromObject(candidateFromLookup, list, seen, getTrackingId);
  if (candidateByUid && candidateByUid !== candidateFromLookup) {
    collectUidsFromObject(candidateByUid, list, seen, getTrackingId);
  }
  if (typeof questionOrId === 'object') {
    collectUidsFromObject(questionOrId, list, seen, getTrackingId);
  }
  if (requestedId) {
    pushUnique(list, seen, requestedId);
  }
  return list;
};

const inferStreamFromSourcePapers = (uid: string, sourcePapers: any[]): ProgressStream | null => {
  if (!Array.isArray(sourcePapers) || sourcePapers.length === 0) return null;
  let hasDa = false;
  let hasStandard = false;
  for (const sp of sourcePapers) {
    if (!sp || clean(sp.uid) !== uid) continue;
    const track = clean(sp.track).toLowerCase();
    if (track === 'da') hasDa = true;
    else if (track) hasStandard = true;
  }
  if (hasDa && hasStandard) return 'both';
  if (hasDa) return 'da';
  if (hasStandard) return 'standard';
  return null;
};

const inferTargetStream = (
  uid: string,
  resolvedObj: any,
  originalObj: any,
  options: ResolveAliasOptions
): ProgressStream => {
  if (defaultIsIsroUid(uid) || options.isIsro?.(uid)) {
    return 'isro';
  }
  if (defaultIsUgcnetUid(uid) || options.isUgcnet?.(uid)) {
    return 'ugcnet';
  }
  const canMergeApt = options.canMergeAptitude !== false;
  if (canMergeApt && (defaultIsAptitudeUid(uid) || options.isAptitudeId?.(uid))) {
    return 'aptitude';
  }

  const streamHint =
    resolvedObj?.alias_streams?.[uid] ||
    originalObj?.alias_streams?.[uid];
  if (streamHint === 'both' || streamHint === 'da' || streamHint === 'standard') {
    return streamHint;
  }

  const fromPapers = inferStreamFromSourcePapers(
    uid,
    resolvedObj?.source_papers || originalObj?.source_papers || []
  );
  if (fromPapers) {
    return fromPapers;
  }

  if (defaultIsDaUid(uid) || options.isDa?.(uid)) {
    return 'da';
  }

  return 'standard';
};

export const resolveQuestionAliasGroup = (
  questionOrId: any,
  options: ResolveAliasOptions = {}
): ResolvedAliasGroup | null => {
  if (!questionOrId) return null;

  const isStringInput = typeof questionOrId === 'string';
  const requestedId = isStringInput
    ? clean(questionOrId)
    : (options.getTrackingId
        ? clean(options.getTrackingId(questionOrId))
        : clean(questionOrId.question_uid || questionOrId.uid || questionOrId.id));

  if (!requestedId && isStringInput) return null;

  const lookupPrimary = requestedId && options.lookupQuestion ? options.lookupQuestion(requestedId) : null;
  const lookupByQuestionUid =
    !isStringInput && questionOrId?.question_uid && options.lookupQuestion
      ? options.lookupQuestion(clean(questionOrId.question_uid))
      : null;

  const lookupObj = lookupPrimary || lookupByQuestionUid || null;
  const originalObj = isStringInput ? null : questionOrId;
  const resolvedObj =
    lookupObj?.alias_uids?.length || lookupObj?.is_ga_overlay
      ? lookupObj
      : (originalObj?.alias_uids?.length || originalObj?.is_ga_overlay
          ? originalObj
          : (lookupObj || originalObj));

  const canonicalFromResolved = resolvedObj
    ? (options.getTrackingId
        ? clean(options.getTrackingId(resolvedObj))
        : clean(resolvedObj.question_uid || resolvedObj.uid || resolvedObj.id))
    : '';
  const hasOverlayGroup = Boolean(
    resolvedObj &&
      (resolvedObj.is_ga_overlay ||
        resolvedObj.group_key ||
        (Array.isArray(resolvedObj.alias_uids) && resolvedObj.alias_uids.length > 0))
  );
  const canonicalUid = (hasOverlayGroup && canonicalFromResolved) ? canonicalFromResolved : (requestedId || canonicalFromResolved);

  if (!canonicalUid) return null;

  const list: string[] = [];
  const seen = new Set<string>();
  pushUnique(list, seen, canonicalUid);
  if (resolvedObj) collectUidsFromObject(resolvedObj, list, seen, options.getTrackingId);
  if (originalObj && originalObj !== resolvedObj) {
    collectUidsFromObject(originalObj, list, seen, options.getTrackingId);
  }
  pushUnique(list, seen, requestedId);

  const targets: AliasProgressTarget[] = list.map((uid) => {
    const inferred = inferTargetStream(uid, resolvedObj, originalObj, options);
    if (!hasOverlayGroup && uid === canonicalUid) {
      if (originalObj && options.isIsro?.(originalObj)) {
        return { uid, stream: 'isro' };
      }
      if (originalObj && options.isUgcnet?.(originalObj)) {
        return { uid, stream: 'ugcnet' };
      }
      if (originalObj && options.isDa?.(originalObj) && inferred === 'standard') {
        return { uid, stream: 'da' };
      }
    }
    return { uid, stream: inferred };
  });

  const canonicalTarget = targets.find((t) => t.uid === canonicalUid);
  let canonicalStream: ConcreteProgressStream;
  if (!canonicalTarget || canonicalTarget.stream === 'both') {
    const sourceTrack = clean(resolvedObj?.source_track || originalObj?.source_track).toLowerCase();
    canonicalStream =
      defaultIsDaUid(canonicalUid) || sourceTrack === 'da' || (!hasOverlayGroup && originalObj && options.isDa?.(originalObj))
        ? 'da'
        : 'standard';
  } else {
    canonicalStream = canonicalTarget.stream;
  }

  return {
    requestedId: requestedId || canonicalUid,
    canonicalUid,
    canonicalStream,
    aliasUids: list,
    targets,
  };
};
