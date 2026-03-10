import { CSLJSON } from '../types';
import { StringUtils } from './file-utils';

type TemplateContext = Record<string, unknown>;

/**
 * 模板渲染工具（用于 note filename / citekey）
 * 支持:
 * - 变量: {{title}} {{year}} {{citekey}} {{authors_family.0}}
 * - 过滤器: |lowercase |uppercase |slug
 */
export class TemplateUtils {
  static buildContext(cslJson: CSLJSON): TemplateContext {
    const authors = Array.isArray(cslJson.author) ? cslJson.author : [];
    const authorsFamily = authors.map(author => (author.family || '').trim()).filter(Boolean);
    const authorsGiven = authors.map(author => (author.given || '').trim()).filter(Boolean);
    const authorsLiteral = authors.map(author => (author.literal || '').trim()).filter(Boolean);
    const year = this.extractYear(cslJson);

    const fallbackCitekey = StringUtils.generateCitekey(authors, year, cslJson.title);

    return {
      id: cslJson.id || '',
      type: cslJson.type || '',
      title: cslJson.title || '',
      container_title: cslJson['container-title'] || '',
      doi: cslJson.DOI || '',
      url: cslJson.URL || '',
      year: year ? String(year) : '',
      authors_family: authorsFamily,
      authors_given: authorsGiven,
      authors_literal: authorsLiteral,
      citekey: fallbackCitekey
    };
  }

  static render(template: string, context: TemplateContext): string {
    if (!template || !template.includes('{{')) {
      return template || '';
    }

    return template.replace(/\{\{\s*([^}]+)\s*\}\}/g, (_matched, rawExpression: string) => {
      const expression = rawExpression.trim();
      const [pathExpr, ...filters] = expression.split('|').map(part => part.trim()).filter(Boolean);
      const rawValue = this.resolvePath(context, pathExpr);

      let rendered = this.toStringValue(rawValue);
      for (const filter of filters) {
        rendered = this.applyFilter(rendered, filter);
      }
      return rendered;
    });
  }

  private static resolvePath(context: TemplateContext, pathExpr: string): unknown {
    if (!pathExpr) return '';

    const parts = pathExpr.split('.').map(part => part.trim()).filter(Boolean);
    let current: unknown = context;
    for (const part of parts) {
      if (current === null || current === undefined) {
        return '';
      }

      if (Array.isArray(current)) {
        const index = Number(part);
        if (!Number.isInteger(index) || index < 0 || index >= current.length) {
          return '';
        }
        current = current[index];
        continue;
      }

      if (typeof current === 'object') {
        current = (current as Record<string, unknown>)[part];
        continue;
      }

      return '';
    }

    return current;
  }

  private static toStringValue(value: unknown): string {
    if (value === null || value === undefined) return '';
    if (Array.isArray(value)) return value.join(' ');
    return String(value);
  }

  private static applyFilter(value: string, filter: string): string {
    switch (filter.toLowerCase()) {
      case 'lowercase':
      case 'lower':
        return value.toLowerCase();
      case 'uppercase':
      case 'upper':
        return value.toUpperCase();
      case 'slug':
        return value
          .normalize('NFKC')
          .toLowerCase()
          .replace(/[^\p{L}\p{N}]+/gu, '-')
          .replace(/^-+|-+$/g, '');
      default:
        return value;
    }
  }

  private static extractYear(cslJson: CSLJSON): number | undefined {
    const year = cslJson.issued?.['date-parts']?.[0]?.[0];
    if (typeof year !== 'number' || !Number.isFinite(year)) return undefined;
    return year;
  }
}
