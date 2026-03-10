import { CSLJSON, CSLName } from '../types';

function extractIssuedYear(cslJson: CSLJSON): string {
  const year = cslJson.issued?.['date-parts']?.[0]?.[0];
  return year ? String(year) : 'n.d.';
}

function ensureSentence(text?: string): string {
  const value = (text || '').trim();
  if (!value) {
    return '';
  }

  return /[.!?。！？]$/.test(value) ? value : `${value}.`;
}

function formatGivenNameInitials(given?: string): string {
  if (!given) {
    return '';
  }

  const tokens = given
    .split(/[\s-]+/)
    .map((token) => token.trim())
    .filter(Boolean);

  return tokens.map((token) => `${token.charAt(0).toUpperCase()}.`).join(' ');
}

function formatAuthor(author: CSLName): string {
  if (author.literal) {
    return author.literal.trim();
  }

  const family = [
    author['non-dropping-particle'],
    author.family,
    author.suffix
  ]
    .map((value) => value?.trim())
    .filter(Boolean)
    .join(' ');

  const initials = formatGivenNameInitials(author.given);
  if (family && initials) {
    return `${family}, ${initials}`;
  }

  return family || initials || '';
}

function formatAuthorList(authors?: CSLName[]): string {
  if (!authors || authors.length === 0) {
    return 'Unknown author';
  }

  const formatted = authors.map(formatAuthor).filter(Boolean);
  if (formatted.length === 0) {
    return 'Unknown author';
  }
  if (formatted.length === 1) {
    return formatted[0];
  }
  if (formatted.length === 2) {
    return `${formatted[0]}, & ${formatted[1]}`;
  }

  return `${formatted.slice(0, -1).join(', ')}, & ${formatted[formatted.length - 1]}`;
}

function formatLocatorParts(cslJson: CSLJSON): string {
  const volume = cslJson.volume ? `*${String(cslJson.volume)}*` : '';
  const issue = cslJson.issue ? `(${String(cslJson.issue)})` : '';
  const page = cslJson.page ? String(cslJson.page) : '';

  const volumeIssue = `${volume}${issue}`.trim();
  if (volumeIssue && page) {
    return `${volumeIssue}, ${page}`;
  }

  return volumeIssue || page;
}

function formatIdentifierSuffix(cslJson: CSLJSON): string {
  if (cslJson.DOI) {
    return `https://doi.org/${cslJson.DOI}`;
  }

  if (cslJson.arXiv) {
    return `arXiv:${cslJson.arXiv}`;
  }

  return cslJson.URL?.trim() || '';
}

export function formatApa7Citation(cslJson: CSLJSON): string {
  const authorText = formatAuthorList(cslJson.author);
  const yearText = `(${extractIssuedYear(cslJson)}).`;
  const titleText = ensureSentence(cslJson.title);
  const identifierSuffix = formatIdentifierSuffix(cslJson);

  if (cslJson.arXiv && !cslJson.DOI) {
    const parts = [
      authorText,
      yearText,
      titleText,
      ensureSentence(`*arXiv preprint* ${identifierSuffix}`)
    ].filter(Boolean);

    return parts.join(' ');
  }

  if (cslJson.type === 'book') {
    const publisher = cslJson.publisher ? `${cslJson.publisher}.` : '';
    const parts = [
      authorText,
      yearText,
      `*${(cslJson.title || '').trim()}*.`,
      publisher,
      identifierSuffix
    ].filter(Boolean);

    return parts.join(' ').trim();
  }

  const containerTitle = cslJson['container-title']
    ? `*${cslJson['container-title'].trim()}*`
    : '';
  const locator = formatLocatorParts(cslJson);
  const sourceParts = [containerTitle, locator].filter(Boolean).join(', ');
  const sourceText = sourceParts ? `${sourceParts}.` : '';

  const parts = [
    authorText,
    yearText,
    titleText,
    sourceText,
    identifierSuffix
  ].filter(Boolean);

  return parts.join(' ').trim();
}
