import { Candidate, Evidence, Fetcher, Identifier, SearchQuery } from '../types';

export class EnglishPipeline {
  constructor(private readonly fetchers: Fetcher[]) {}

  async search(evidence: Evidence): Promise<Candidate[]> {
    const candidates: Candidate[] = [];
    const identifiers = evidence.searchQueries?.identifierQueries || this.identifiersFromEvidence(evidence);

    for (const identifier of identifiers) {
      const results = await this.searchByIdentifier(identifier);
      candidates.push(...results);
      if (results.some((candidate) => Boolean(candidate.cslJson.DOI))) {
        break;
      }
    }

    const queryLayers = this.buildQueries(evidence);
    for (const query of queryLayers) {
      const results = await this.searchByQuery(query);
      candidates.push(...results);
    }

    return this.deduplicateAndSort(candidates);
  }

  private async searchByIdentifier(identifier: Identifier): Promise<Candidate[]> {
    const results = await Promise.all(
      this.fetchers.map((fetcher) => fetcher.resolveById(identifier))
    );
    return this.deduplicateAndSort(results.flat());
  }

  private async searchByQuery(query: SearchQuery): Promise<Candidate[]> {
    const results = await Promise.all(
      this.fetchers.map((fetcher) => fetcher.searchByQuery(query))
    );
    return this.deduplicateAndSort(results.flat());
  }

  private buildQueries(evidence: Evidence): SearchQuery[] {
    const strictTitle = evidence.searchQueries?.strictTitle || evidence.titleCandidates[0]?.value;
    const relaxedTitle = evidence.searchQueries?.relaxedTitle;
    const author = evidence.authorCandidates[0]?.family;
    const year = evidence.yearCandidates[0]?.value;
    const container = evidence.containerCandidates[0]?.value;
    const queries: SearchQuery[] = [];

    if (strictTitle) {
      queries.push({ title: strictTitle, container, languageHint: 'en' });
    }
    if (strictTitle && author) {
      queries.push({ title: strictTitle, author, year, container, languageHint: 'en' });
    }
    if (relaxedTitle && relaxedTitle !== strictTitle) {
      queries.push({ title: relaxedTitle, year, container, languageHint: 'en' });
    }

    return queries;
  }

  private identifiersFromEvidence(evidence: Evidence): Identifier[] {
    const identifiers: Identifier[] = [];
    if (evidence.identifiers.doi) {
      identifiers.push({ type: 'doi', value: evidence.identifiers.doi });
    }
    if (evidence.identifiers.pmid) {
      identifiers.push({ type: 'pmid', value: evidence.identifiers.pmid });
    }
    if (evidence.identifiers.arxiv) {
      identifiers.push({ type: 'arxiv', value: evidence.identifiers.arxiv });
    }
    if (evidence.identifiers.isbn) {
      identifiers.push({ type: 'isbn', value: evidence.identifiers.isbn });
    }
    return identifiers;
  }

  private deduplicateAndSort(candidates: Candidate[]): Candidate[] {
    const merged = new Map<string, Candidate>();

    for (const candidate of candidates) {
      const key = this.buildCandidateKey(candidate);
      const existing = merged.get(key);
      if (!existing || candidate.confidence > existing.confidence) {
        merged.set(key, existing ? this.mergeCandidates(existing, candidate) : candidate);
      } else if (existing) {
        merged.set(key, this.mergeCandidates(existing, candidate));
      }
    }

    return Array.from(merged.values()).sort((a, b) => b.confidence - a.confidence);
  }

  private buildCandidateKey(candidate: Candidate): string {
    const doi = candidate.cslJson.DOI?.toLowerCase().trim();
    const arxiv = candidate.cslJson.arXiv?.toLowerCase().replace(/v\d+$/i, '').trim();
    const title = candidate.cslJson.title?.toLowerCase().trim();
    const year = candidate.cslJson.issued?.['date-parts']?.[0]?.[0];
    const author = candidate.cslJson.author?.[0]?.family?.toLowerCase().trim()
      || candidate.cslJson.author?.[0]?.literal?.toLowerCase().trim();

    return doi || arxiv || [title, author, year].filter(Boolean).join('::') || `${candidate.source}::${candidate.provenance.recordId}`;
  }

  private mergeCandidates(primary: Candidate, secondary: Candidate): Candidate {
    const preferred = this.pickPreferred(primary, secondary);
    const supplement = preferred === primary ? secondary : primary;

    return {
      ...preferred,
      rawData: preferred.rawData,
      confidence: Math.max(primary.confidence, secondary.confidence),
      cslJson: {
        ...supplement.cslJson,
        ...preferred.cslJson,
        abstract: preferred.cslJson.abstract || supplement.cslJson.abstract,
        URL: preferred.cslJson.URL || supplement.cslJson.URL,
        arXiv: preferred.cslJson.arXiv || supplement.cslJson.arXiv
      }
    };
  }

  private pickPreferred(a: Candidate, b: Candidate): Candidate {
    const scoreA = this.preferenceScore(a);
    const scoreB = this.preferenceScore(b);
    if (scoreA === scoreB) {
      return a.confidence >= b.confidence ? a : b;
    }
    return scoreA > scoreB ? a : b;
  }

  private preferenceScore(candidate: Candidate): number {
    if (candidate.source === 'crossref' && candidate.cslJson.DOI) {
      return 4;
    }
    if (candidate.source === 'arxiv' && candidate.cslJson.arXiv && !candidate.cslJson.DOI) {
      return 3;
    }
    if (candidate.source === 'openalex') {
      return 2;
    }
    return 1;
  }
}
