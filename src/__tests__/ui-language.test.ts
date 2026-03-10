import { App } from 'obsidian';
import { PdfMetadataSettingsTab } from '../settings';
import { CandidateSelectionModal } from '../ui/candidate-modal';
import { Candidate, CSLJSON, DEFAULT_SETTINGS } from '../types';
import { setUiLanguage } from '../i18n';

jest.mock('obsidian');

describe('UI language localization', () => {
  test('settings tab should render English text when uiLanguage=en', () => {
    const plugin = {
      settings: {
        ...DEFAULT_SETTINGS,
        uiLanguage: 'en' as const
      },
      saveSettings: jest.fn(async () => undefined)
    };
    const tab = new PdfMetadataSettingsTab(new App(), plugin);

    tab.display();

    expect(tab.containerEl.textContent).toContain('PDF metadata extractor settings');
    expect(tab.containerEl.textContent).toContain('General');
  });

  test('candidate modal should render English text when uiLanguage=en', () => {
    setUiLanguage('en');
    const cslJson: CSLJSON = {
      id: 'c1',
      type: 'article-journal',
      title: 'Sample Title',
      author: [{ family: 'Smith', given: 'Alice' }],
      DOI: '10.1234/demo'
    };
    const candidate: Candidate = {
      source: 'crossref',
      rawData: {},
      cslJson,
      confidence: 0.91,
      provenance: {
        provider: 'crossref',
        recordId: 'c1',
        retrievedAt: '2026-03-10T00:00:00.000Z'
      },
      scoreDetails: {
        titleSimilarity: 0.9,
        authorOverlap: 0.8,
        yearConsistency: 0.7,
        containerSimilarity: 0.6,
        identifierMatch: 1,
        overallScore: 0.91
      }
    };

    const modal = new CandidateSelectionModal(new App(), [candidate], 'en');
    modal.onOpen();

    expect(modal.contentEl.textContent).toContain('Choose the correct reference');
    expect(modal.contentEl.textContent).toContain('Source: crossref');
  });
});
