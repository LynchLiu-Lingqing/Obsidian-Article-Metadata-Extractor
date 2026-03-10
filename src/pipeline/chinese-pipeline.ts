import { Candidate, Evidence } from '../types';
import { CNKIFetcher } from '../fetcher/cnki-fetcher';

export class ChinesePipeline {
  constructor(private readonly cnkiFetcher: CNKIFetcher) {}

  async search(evidence: Evidence): Promise<Candidate[]> {
    const candidates: Candidate[] = [];
    const strictTitle = evidence.searchQueries?.strictTitle || evidence.titleCandidates[0]?.value;
    const relaxedTitle = evidence.searchQueries?.relaxedTitle;
    const titleAuthor = evidence.searchQueries?.titleAuthor;
    const identifierQueries = evidence.searchQueries?.identifierQueries || [];

    for (const identifier of identifierQueries) {
      const results = await this.cnkiFetcher.resolveById(identifier);
      if (results.length > 0) {
        candidates.push(...results);
        return this.deduplicate(candidates);
      }
    }

    const queryCandidates = [strictTitle, relaxedTitle, titleAuthor]
      .map((query) => query?.trim())
      .filter((query, index, arr): query is string => Boolean(query) && arr.indexOf(query) === index);

    for (const query of queryCandidates) {
      const results = await this.cnkiFetcher.searchByQuery({
        title: query,
        languageHint: 'zh'
      });
      if (results.length > 0) {
        candidates.push(...results);
        break;
      }
    }

    return this.deduplicate(candidates);
  }

  private deduplicate(candidates: Candidate[]): Candidate[] {
    const seen = new Set<string>();
    return candidates.filter((candidate) => {
      const key = [
        candidate.cslJson.DOI?.toLowerCase(),
        candidate.cslJson.title?.toLowerCase(),
        candidate.provenance.recordId
      ].filter(Boolean).join('::');

      if (!key || seen.has(key)) {
        return !key;
      }
      seen.add(key);
      return true;
    });
  }
}
