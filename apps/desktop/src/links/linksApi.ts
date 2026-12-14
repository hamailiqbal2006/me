import { invoke } from '@tauri-apps/api/core';
import { isTauriRuntime, toUserFriendlyError } from '../learn/learningApi';
export {
  getFallbackMonogramBadge,
  suggestWebsiteNameFromUrl,
  validateLinkUrlClient,
} from './linksHelpers.ts';

export type LinkIconStatus = 'pending' | 'ready' | 'fallback' | 'failed';

export interface LinkCategory {
  readonly id: string;
  readonly name: string;
  readonly isDefault: boolean;
  readonly sortOrder: number;
  readonly linkCount: number;
  readonly createdAtUtc: string;
  readonly updatedAtUtc: string;
}

export interface SavedLink {
  readonly id: string;
  readonly categoryId: string;
  readonly name: string;
  readonly url: string;
  readonly domain: string;
  readonly sortOrder: number;
  readonly iconPath: string | null;
  readonly iconMime: string | null;
  readonly iconStatus: LinkIconStatus;
  readonly iconDataUrl: string | null;
  readonly createdAtUtc: string;
  readonly updatedAtUtc: string;
}

export interface LinksWorkspaceData {
  readonly categories: LinkCategory[];
  readonly links: SavedLink[];
}

async function tauriInvoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  if (!isTauriRuntime()) {
    throw new Error('ME. Links persistence requires the native Tauri desktop application.');
  }
  return invoke<T>(command, args);
}

export async function listLinksWorkspace(): Promise<LinksWorkspaceData> {
  return tauriInvoke<LinksWorkspaceData>('list_links_workspace');
}

export async function reorderSavedLinks(
  categoryId: string,
  orderedLinkIds: string[]
): Promise<void> {
  return tauriInvoke<void>('reorder_saved_links', {
    input: {
      categoryId,
      orderedLinkIds,
      nowUtc: new Date().toISOString(),
    },
  });
}

export async function createLinkCategory(name: string): Promise<LinkCategory> {
  return tauriInvoke<LinkCategory>('create_link_category', {
    input: {
      name,
      nowUtc: new Date().toISOString(),
    },
  });
}

export async function renameLinkCategory(categoryId: string, name: string): Promise<LinkCategory> {
  return tauriInvoke<LinkCategory>('rename_link_category', {
    input: {
      categoryId,
      name,
      nowUtc: new Date().toISOString(),
    },
  });
}

export async function deleteLinkCategory(
  categoryId: string,
  moveLinksToCategoryId?: string | null
): Promise<void> {
  return tauriInvoke<void>('delete_link_category', {
    input: {
      categoryId,
      moveLinksToCategoryId: moveLinksToCategoryId ?? null,
      nowUtc: new Date().toISOString(),
    },
  });
}

export async function addSavedLink(input: {
  categoryId: string;
  name: string;
  url: string;
}): Promise<SavedLink> {
  return tauriInvoke<SavedLink>('add_saved_link', {
    input: {
      categoryId: input.categoryId,
      name: input.name,
      url: input.url,
      nowUtc: new Date().toISOString(),
    },
  });
}

export async function updateSavedLink(input: {
  linkId: string;
  categoryId: string;
  name: string;
  url: string;
}): Promise<SavedLink> {
  return tauriInvoke<SavedLink>('update_saved_link', {
    input: {
      linkId: input.linkId,
      categoryId: input.categoryId,
      name: input.name,
      url: input.url,
      nowUtc: new Date().toISOString(),
    },
  });
}

export async function deleteSavedLink(linkId: string): Promise<void> {
  return tauriInvoke<void>('delete_saved_link', { linkId });
}

export async function refreshLinkIcon(linkId: string, force = false): Promise<SavedLink> {
  return tauriInvoke<SavedLink>('refresh_link_icon', { linkId, force });
}

export async function openExternalLink(url: string): Promise<void> {
  return tauriInvoke<void>('open_external_link', { url });
}

export { toUserFriendlyError };
