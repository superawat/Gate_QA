import { AnswerService } from "../services/AnswerService";
import { AptitudeQuestionService } from "../services/AptitudeQuestionService";
import { BranchQuestionService } from "../services/BranchQuestionService";
import { DaQuestionService } from "../services/DaQuestionService";
import { IsroQuestionService } from "../services/IsroQuestionService";
import { UgcnetQuestionService } from "../services/UgcnetQuestionService";
import { QuestionService } from "../services/QuestionService";
import { getQuestionTrack, isDaQuestion, isIsroQuestion, isUgcnetQuestion } from "./examTrack";

export const resolveQuestionByUidSync = (uid = "") => {
  const cleanUid = String(uid || "").trim();
  if (!cleanUid) return null;
  if (cleanUid.startsWith("APT-") && typeof AptitudeQuestionService?.getQuestionByUid === "function") {
    return AptitudeQuestionService.getQuestionByUid(cleanUid);
  }
  if (isDaQuestion({ question_uid: cleanUid }) && typeof DaQuestionService?.questionsByUid?.get === "function") {
    return DaQuestionService.questionsByUid.get(cleanUid) || null;
  }
  if (isIsroQuestion({ question_uid: cleanUid }) && typeof IsroQuestionService?.questionsByUid?.get === "function") {
    return IsroQuestionService.questionsByUid.get(cleanUid) || null;
  }
  if (isUgcnetQuestion({ question_uid: cleanUid }) && typeof UgcnetQuestionService?.questionsByUid?.get === "function") {
    return UgcnetQuestionService.questionsByUid.get(cleanUid) || null;
  }
  if (typeof BranchQuestionService?.getQuestionByUid === "function") {
    const branchMatch = BranchQuestionService.getQuestionByUid(cleanUid);
    if (branchMatch) return branchMatch;
  }
  if (typeof QuestionService?.getQuestionByUid === "function") {
    return QuestionService.getQuestionByUid(cleanUid);
  }
  return null;
};

const resolveBranchTrackFromQuestionOrUid = (target = null, targetUid = "") => {
  const explicitTrack = getQuestionTrack(target);
  if (["ec", "ee", "me", "ce"].includes(explicitTrack)) {
    return explicitTrack;
  }
  const match = String(targetUid || "").match(/^(?:pp:)?(ec|ee|me|ce):/i);
  return match ? match[1].toLowerCase() : "";
};

export const hydrateQuestionDetailForUid = async (question = null, uid = "") => {
  const target = question || resolveQuestionByUidSync(uid) || { question_uid: uid };
  const targetUid = String(target?.question_uid || uid || "").trim();
  if (!targetUid) return target;

  if (!AnswerService.loaded && typeof AnswerService.init === "function") {
    try {
      await AnswerService.init();
    } catch {
      // Non-fatal: embedded/service answers may still resolve on detail records.
    }
  }

  if (targetUid.startsWith("APT-")) {
    if (!AptitudeQuestionService.loaded && typeof AptitudeQuestionService.init === "function") {
      await AptitudeQuestionService.init();
    }
    const indexed = AptitudeQuestionService.getQuestionByUid?.(targetUid) || target;
    return await AptitudeQuestionService.ensureQuestionDetail?.(indexed) || indexed;
  }

  if (isDaQuestion(target) || targetUid.startsWith("da:")) {
    if (!DaQuestionService.loaded && typeof DaQuestionService.init === "function") {
      await DaQuestionService.init();
    }
    return await DaQuestionService.ensureQuestionDetail?.(target) || target;
  }

  if (isIsroQuestion(target) || targetUid.startsWith("isro:")) {
    if (!IsroQuestionService.loaded && typeof IsroQuestionService.init === "function") {
      await IsroQuestionService.init();
    }
    return await IsroQuestionService.ensureQuestionDetail?.(target) || target;
  }

  if (isUgcnetQuestion(target) || targetUid.startsWith("ugcnet:")) {
    if (!UgcnetQuestionService.loaded && typeof UgcnetQuestionService.init === "function") {
      await UgcnetQuestionService.init();
    }
    return await UgcnetQuestionService.ensureQuestionDetail?.(target) || target;
  }

  const branchTrack = resolveBranchTrackFromQuestionOrUid(target, targetUid);
  if (branchTrack || targetUid.startsWith("pp:")) {
    const resolvedTrack = branchTrack || getQuestionTrack(target);
    if (resolvedTrack && !BranchQuestionService.isLoaded?.(resolvedTrack) && typeof BranchQuestionService.init === "function") {
      await BranchQuestionService.init(resolvedTrack);
    }
    const indexed = BranchQuestionService.getQuestionByUid?.(targetUid) || target;
    return await BranchQuestionService.ensureQuestionDetail?.(indexed) || indexed;
  }

  if (!QuestionService.loaded && typeof QuestionService.init === "function") {
    await QuestionService.init();
  }
  const indexed = QuestionService.getQuestionByUid?.(targetUid) || target;
  if (typeof QuestionService.ensureQuestionDetail === "function") {
    return await QuestionService.ensureQuestionDetail(indexed) || indexed;
  }
  return indexed;
};

