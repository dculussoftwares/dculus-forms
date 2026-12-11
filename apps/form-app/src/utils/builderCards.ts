import { FieldType, buildPageTree } from '@dculus/types';
import type { FormField, FormPage, PageNode } from '@dculus/types';

/**
 * Cards of the card-mode builder canvas (docs/card-forms-strategy.md §4).
 *
 * Splits each page the way respondents see it (`buildFlowSteps(pages, 'cards')`): rich text joins
 * the question after it, a grid is one card, trailing rich text is a statement card. The builder
 * also needs a card for everything an author can edit but a respondent never sees as a card:
 * hidden fields, grids without answerable children, and empty pages.
 */
export type BuilderCardKind = 'question' | 'grid' | 'statement' | 'hidden' | 'empty';

export interface BuilderCardNode {
  node: PageNode;
  /** Visual insert slot before this node (same counting as the page canvas's drop indicators). */
  start: number;
}

export interface BuilderCard {
  /** `${pageId}::${anchorId}`, or the page id for an empty page. */
  key: string;
  pageId: string;
  kind: BuilderCardKind;
  /** Field ids selecting this card: every node's own id plus grid children. */
  fieldIds: string[];
  /** The question or grid the card is about (the first node for statement cards). */
  anchorId?: string;
  nodes: BuilderCardNode[];
  /** Insert slot before the card's first node and after its last one. */
  start: number;
  end: number;
  /** Id of the page's node right after this card (null at the end of the page): the drop slot's anchor. */
  nextNodeId: string | null;
}

const nodeId = (node: PageNode): string => (node.kind === 'field' ? node.field.id : node.grid.id);
const nodeSize = (node: PageNode): number =>
  node.kind === 'field' ? 1 : 1 + node.columns.reduce((sum, column) => sum + column.fields.length, 0);
const nodeFieldIds = (node: PageNode): string[] =>
  node.kind === 'field'
    ? [node.field.id]
    : [node.grid.id, ...node.columns.flatMap((column) => column.fields.map((child: FormField) => child.id))];

export function buildBuilderCards(pages: FormPage[]): BuilderCard[] {
  const cards: BuilderCard[] = [];

  for (const page of pages) {
    const pageCards: BuilderCard[] = [];
    let preamble: BuilderCardNode[] = [];
    let cursor = 0;

    const push = (kind: BuilderCardKind, nodes: BuilderCardNode[], anchor: PageNode) => {
      const last = nodes[nodes.length - 1];
      pageCards.push({
        key: `${page.id}::${nodeId(anchor)}`,
        pageId: page.id,
        kind,
        fieldIds: nodes.flatMap(({ node }) => nodeFieldIds(node)),
        anchorId: nodeId(anchor),
        nodes,
        start: nodes[0].start,
        end: last.start + nodeSize(last.node),
        nextNodeId: null,
      });
    };

    for (const node of buildPageTree(page.fields ?? [])) {
      const entry = { node, start: cursor };
      cursor += nodeSize(node);
      if (node.kind === 'grid') {
        push('grid', [...preamble, entry], node);
        preamble = [];
        continue;
      }
      if (node.field.type === FieldType.RICH_TEXT_FIELD) {
        preamble.push(entry);
        continue;
      }
      if (node.field.type === FieldType.HIDDEN_FIELD) {
        // Not a respondent card. Cards stay in page order, so pending rich text becomes its own
        // statement card here (respondents never see the hidden field between them).
        if (preamble.length > 0) push('statement', preamble, preamble[0].node);
        preamble = [];
        push('hidden', [entry], node);
        continue;
      }
      push('question', [...preamble, entry], node);
      preamble = [];
    }
    if (preamble.length > 0) push('statement', preamble, preamble[0].node);

    pageCards.forEach((card, index) => {
      const next = pageCards[index + 1];
      card.nextNodeId = next ? nodeId(next.nodes[0].node) : null;
    });
    if (pageCards.length === 0) {
      pageCards.push({ key: page.id, pageId: page.id, kind: 'empty', fieldIds: [], nodes: [], start: 0, end: 0, nextNodeId: null });
    }
    cards.push(...pageCards);
  }
  return cards;
}

/** The card holding the selected field, else the selected page's first card, else the first card. */
export function findBuilderCardIndex(
  cards: BuilderCard[],
  selectedFieldId: string | null | undefined,
  selectedPageId: string | null | undefined
): number {
  if (cards.length === 0) return -1;
  if (selectedFieldId) {
    const holder = cards.findIndex((card) => card.fieldIds.includes(selectedFieldId));
    if (holder !== -1) return holder;
  }
  if (selectedPageId) {
    const first = cards.findIndex((card) => card.pageId === selectedPageId);
    if (first !== -1) return first;
  }
  return 0;
}
