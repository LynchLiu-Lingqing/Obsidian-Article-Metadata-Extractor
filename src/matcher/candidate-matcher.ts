import { Evidence, Candidate, MatchResult } from '../types';
import { SimilarityUtils } from '../utils/string-utils';
import { CONSTANTS } from '../constants';

/**
 * 候选匹配器
 */
export class CandidateMatcher {
  private thresholds: {
    autoAccept: number;
    candidatePanel: number;
  };

  constructor(options?: { autoAcceptThreshold?: number; candidatePanelThreshold?: number }) {
    const autoAccept = options?.autoAcceptThreshold ?? CONSTANTS.CONFIDENCE_THRESHOLDS.AUTO_ACCEPT;
    const candidatePanel = options?.candidatePanelThreshold ?? CONSTANTS.CONFIDENCE_THRESHOLDS.CANDIDATE_PANEL;

    this.thresholds = {
      autoAccept,
      candidatePanel: Math.min(candidatePanel, autoAccept)
    };
  }

  /**
   * 匹配证据与候选结果
   */
  match(evidence: Evidence, candidates: Candidate[]): MatchResult {
    if (candidates.length === 0) {
      return {
        sortedCandidates: [],
        confidence: 'low',
        explanation: '没有找到候选结果'
      };
    }

    // 为每个候选计算详细评分
    const scoredCandidates = candidates.map(candidate => {
      const scores = this.calculateScores(evidence, candidate);
      return {
        ...candidate,
        confidence: scores.overallScore,
        scoreDetails: scores
      };
    });

    // 按总分排序
    const sortedCandidates = scoredCandidates.sort((a, b) => 
      b.scoreDetails.overallScore - a.scoreDetails.overallScore
    );

    // 确定最佳匹配
    const bestCandidate = sortedCandidates[0];
    const confidence = this.determineConfidence(bestCandidate.scoreDetails.overallScore);
    
    // 决定是否自动选择
    let autoPick: Candidate | undefined;
    let explanation = '';

    if (bestCandidate.scoreDetails.overallScore >= this.thresholds.autoAccept) {
      autoPick = bestCandidate;
      explanation = `高置信度匹配 (${(bestCandidate.scoreDetails.overallScore * 100).toFixed(1)}%)`;
    } else if (bestCandidate.scoreDetails.overallScore >= this.thresholds.candidatePanel) {
      explanation = `中等置信度，需要人工确认 (${(bestCandidate.scoreDetails.overallScore * 100).toFixed(1)}%)`;
    } else {
      explanation = `低置信度，建议手动查找 (${(bestCandidate.scoreDetails.overallScore * 100).toFixed(1)}%)`;
    }

    return {
      sortedCandidates,
      autoPick,
      confidence,
      explanation
    };
  }

  /**
   * 计算各项评分
   */
  private calculateScores(evidence: Evidence, candidate: Candidate): any {
    const cslJson = candidate.cslJson;

    // 1. 标题相似度
    const titleSimilarity = this.calculateTitleSimilarity(evidence, cslJson);

    // 2. 作者重合度
    const authorOverlap = this.calculateAuthorOverlap(evidence, cslJson);

    // 3. 年份一致性
    const yearConsistency = this.calculateYearConsistency(evidence, cslJson);

    // 4. 容器相似度
    const containerSimilarity = this.calculateContainerSimilarity(evidence, cslJson);

    // 5. 标识符匹配
    const identifierMatch = this.calculateIdentifierMatch(evidence, candidate);

    // 6. 计算加权总分（对“证据稀疏”场景做权重归一，避免无作者/无年份时被系统性压低）
    const hasTitleEvidence = evidence.titleCandidates.length > 0 && !!cslJson.title;
    const hasAuthorEvidence = evidence.authorCandidates.length > 0 && Array.isArray(cslJson.author) && cslJson.author.length > 0;
    const hasYearEvidence = evidence.yearCandidates.length > 0 && !!cslJson.issued;
    const hasContainerEvidence = evidence.containerCandidates.length > 0 && !!cslJson['container-title'];
    const hasIdentifierEvidence = this.hasIdentifierEvidence(evidence);

    const weightedTotal =
      (hasTitleEvidence ? titleSimilarity * CONSTANTS.SCORING_WEIGHTS.TITLE_SIMILARITY : 0) +
      (hasAuthorEvidence ? authorOverlap * CONSTANTS.SCORING_WEIGHTS.AUTHOR_OVERLAP : 0) +
      (hasYearEvidence ? yearConsistency * CONSTANTS.SCORING_WEIGHTS.YEAR_CONSISTENCY : 0) +
      (hasContainerEvidence ? containerSimilarity * CONSTANTS.SCORING_WEIGHTS.CONTAINER_SIMILARITY : 0) +
      (hasIdentifierEvidence ? identifierMatch * CONSTANTS.SCORING_WEIGHTS.IDENTIFIER_MATCH : 0);

    const activeWeight =
      (hasTitleEvidence ? CONSTANTS.SCORING_WEIGHTS.TITLE_SIMILARITY : 0) +
      (hasAuthorEvidence ? CONSTANTS.SCORING_WEIGHTS.AUTHOR_OVERLAP : 0) +
      (hasYearEvidence ? CONSTANTS.SCORING_WEIGHTS.YEAR_CONSISTENCY : 0) +
      (hasContainerEvidence ? CONSTANTS.SCORING_WEIGHTS.CONTAINER_SIMILARITY : 0) +
      (hasIdentifierEvidence ? CONSTANTS.SCORING_WEIGHTS.IDENTIFIER_MATCH : 0);

    const evidenceScore = activeWeight > 0 ? (weightedTotal / activeWeight) : 0;
    let overallScore = activeWeight > 0
      ? (evidenceScore * 0.85 + candidate.confidence * 0.15)
      : Math.min(0.65, candidate.confidence * 0.7);

    const titleOnlyEvidence = hasTitleEvidence && !hasAuthorEvidence && !hasYearEvidence && !hasContainerEvidence && !hasIdentifierEvidence;
    if (titleOnlyEvidence) {
      // 仅标题证据时不自动接收，统一交给候选面板人工确认
      overallScore = Math.min(overallScore, 0.9);
    }

    // 标题严重不匹配且无标识符命中时，强制降权，防止“高分错配”
    if (evidence.titleCandidates.length > 0 && titleSimilarity < 0.15 && identifierMatch < 1) {
      overallScore = Math.min(overallScore, 0.49);
    }

    // DOI/PMID 等标识符精确命中时，提高可自动选择概率
    if (identifierMatch === 1) {
      overallScore = Math.max(overallScore, 0.95);
    }

    return {
      titleSimilarity,
      authorOverlap,
      yearConsistency,
      containerSimilarity,
      identifierMatch,
      overallScore
    };
  }

  private hasIdentifierEvidence(evidence: Evidence): boolean {
    return Boolean(
      evidence.identifiers.doi ||
      evidence.identifiers.isbn ||
      evidence.identifiers.pmid ||
      evidence.identifiers.arxiv
    );
  }

  /**
   * 计算标题相似度
   */
  private calculateTitleSimilarity(evidence: Evidence, cslJson: any): number {
    if (!cslJson.title || evidence.titleCandidates.length === 0) {
      return 0;
    }

    // 使用最高置信度的标题候选进行比较
    const bestTitleCandidate = evidence.titleCandidates[0];
    return SimilarityUtils.calculateStringSimilarity(
      bestTitleCandidate.value,
      cslJson.title
    );
  }

  /**
   * 计算作者重合度
   */
  private calculateAuthorOverlap(evidence: Evidence, cslJson: any): number {
    if (!cslJson.author || evidence.authorCandidates.length === 0) {
      return 0;
    }

    return SimilarityUtils.calculateAuthorOverlap(
      evidence.authorCandidates,
      cslJson.author
    );
  }

  /**
   * 计算年份一致性
   */
  private calculateYearConsistency(evidence: Evidence, cslJson: any): number {
    if (!cslJson.issued || evidence.yearCandidates.length === 0) {
      return 0;
    }

    const cslYear = this.extractYearFromCSL(cslJson.issued);
    if (!cslYear) return 0;

    // 检查所有年份候选
    let maxConsistency = 0;
    for (const yearCandidate of evidence.yearCandidates) {
      const consistency = SimilarityUtils.calculateYearConsistency(
        yearCandidate.value,
        cslYear
      );
      maxConsistency = Math.max(maxConsistency, consistency);
    }

    return maxConsistency;
  }

  /**
   * 计算容器相似度
   */
  private calculateContainerSimilarity(evidence: Evidence, cslJson: any): number {
    if (!cslJson['container-title'] || evidence.containerCandidates.length === 0) {
      return 0;
    }

    // 检查所有容器候选
    let maxSimilarity = 0;
    for (const containerCandidate of evidence.containerCandidates) {
      const similarity = SimilarityUtils.calculateContainerSimilarity(
        containerCandidate.value,
        cslJson['container-title']
      );
      maxSimilarity = Math.max(maxSimilarity, similarity);
    }

    return maxSimilarity;
  }

  /**
   * 计算标识符匹配度
   */
  private calculateIdentifierMatch(evidence: Evidence, candidate: Candidate): number {
    const identifiers = evidence.identifiers;
    const cslJson = candidate.cslJson;

    // 检查 DOI 匹配
    if (identifiers.doi && cslJson.DOI) {
      if (identifiers.doi.toLowerCase() === cslJson.DOI.toLowerCase()) {
        return 1; // 完全匹配
      }
    }

    // 检查 ISBN 匹配
    if (identifiers.isbn && cslJson.ISBN) {
      const cleanEvidenceISBN = identifiers.isbn.replace(/-/g, '');
      const cleanCSLISBN = cslJson.ISBN.replace(/-/g, '');
      if (cleanEvidenceISBN === cleanCSLISBN) {
        return 0.9; // 很高匹配度
      }
    }

    // 检查 PMID 匹配
    if (identifiers.pmid && cslJson.PMID) {
      if (identifiers.pmid === cslJson.PMID) {
        return 1; // 完全匹配
      }
    }

    // 检查 arXiv 匹配
    if (identifiers.arxiv && cslJson.arXiv) {
      if (identifiers.arxiv === cslJson.arXiv) {
        return 0.9; // 很高匹配度
      }
    }

    return 0; // 无匹配
  }

  /**
   * 从 CSL-JSON 日期对象提取年份
   */
  private extractYearFromCSL(issued: any): number | undefined {
    if (issued && issued['date-parts'] && issued['date-parts'][0]) {
      return issued['date-parts'][0][0];
    }
    return undefined;
  }

  /**
   * 确定置信度等级
   */
  private determineConfidence(score: number): 'high' | 'medium' | 'low' {
    if (score >= this.thresholds.autoAccept) {
      return 'high';
    } else if (score >= this.thresholds.candidatePanel) {
      return 'medium';
    } else {
      return 'low';
    }
  }

  /**
   * 生成匹配解释
   */
  generateExplanation(evidence: Evidence, candidate: Candidate): string {
    const scores = candidate.scoreDetails;
    const explanations: string[] = [];

    if (scores.titleSimilarity > 0.8) {
      explanations.push(`标题高度相似 (${(scores.titleSimilarity * 100).toFixed(1)}%)`);
    } else if (scores.titleSimilarity > 0.5) {
      explanations.push(`标题部分相似 (${(scores.titleSimilarity * 100).toFixed(1)}%)`);
    }

    if (scores.authorOverlap > 0.7) {
      explanations.push(`作者重合度高 (${(scores.authorOverlap * 100).toFixed(1)}%)`);
    }

    if (scores.yearConsistency > 0.8) {
      explanations.push(`年份一致`);
    } else if (scores.yearConsistency > 0) {
      explanations.push(`年份接近`);
    }

    if (scores.containerSimilarity > 0.7) {
      explanations.push(`发表容器相似 (${(scores.containerSimilarity * 100).toFixed(1)}%)`);
    }

    if (scores.identifierMatch > 0.8) {
      explanations.push(`标识符精确匹配`);
    }

    return explanations.length > 0 
      ? explanations.join('; ')
      : '基于多项指标的综合匹配';
  }
}
