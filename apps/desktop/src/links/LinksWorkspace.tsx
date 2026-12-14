import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { m } from 'motion/react';
import { MeButton } from '../components/primitives/BrandAndButtons';
import { MeEmptyState, MeLoadingState } from '../components/primitives/FeedbackAndOverlays';
import { MeSelect, MeTextInput } from '../components/primitives/FormControls';
import { MeIcon } from '../icons/MeIcon';
import {
  DialogMotionSurface,
  MaskedTypography,
  ProgressiveReveal,
} from '../motion/MotionPrimitives';
import { ME_TRANSITION } from '../motion/tokens';
import { moveLinkToPosition } from './linksHelpers';
import {
  addSavedLink,
  createLinkCategory,
  deleteLinkCategory,
  deleteSavedLink,
  getFallbackMonogramBadge,
  listLinksWorkspace,
  openExternalLink,
  refreshLinkIcon,
  reorderSavedLinks,
  renameLinkCategory,
  suggestWebsiteNameFromUrl,
  toUserFriendlyError,
  updateSavedLink,
  validateLinkUrlClient,
  type LinkCategory,
  type SavedLink,
} from './linksApi';

export interface LinksWorkspaceProps {
  readonly theme: 'carbon' | 'ivory';
  readonly reducedMotion: boolean;
  readonly onNotify?: (
    variant: 'general' | 'learning' | 'achievement' | 'warning' | 'success',
    title: string,
    detail: string,
    options?: {
      dedupeKey?: string;
      durationMs?: number;
      recordInCentre?: boolean;
    }
  ) => void;
}

type ModalState =
  | null
  | { kind: 'add_link' }
  | { kind: 'edit_link'; link: SavedLink }
  | { kind: 'delete_link'; link: SavedLink }
  | { kind: 'rename_category'; category: LinkCategory }
  | { kind: 'delete_category'; category: LinkCategory };

export const LinksWorkspace: React.FC<LinksWorkspaceProps> = ({
  theme,
  reducedMotion,
  onNotify,
}) => {
  const [categories, setCategories] = useState<LinkCategory[]>([]);
  const [links, setLinks] = useState<SavedLink[]>([]);
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Inline quick category creation from category strip
  const [inlineNewCatOpen, setInlineNewCatOpen] = useState(false);
  const [inlineNewCatName, setInlineNewCatName] = useState('');
  const [inlineNewCatBusy, setInlineNewCatBusy] = useState(false);

  // Modal state
  const [modal, setModal] = useState<ModalState>(null);

  // Add / Edit Link form state
  const [formCategoryId, setFormCategoryId] = useState('');
  const [formName, setFormName] = useState('');
  const [formUrl, setFormUrl] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [formBusy, setFormBusy] = useState(false);
  const [modalNewCatOpen, setModalNewCatOpen] = useState(false);
  const [modalNewCatName, setModalNewCatName] = useState('');
  const [modalNewCatBusy, setModalNewCatBusy] = useState(false);
  const nameEditedManuallyRef = useRef(false);

  // Rename / Delete Category state
  const [catRenameText, setCatRenameText] = useState('');
  const [catMoveTargetId, setCatMoveTargetId] = useState('');
  const [catModalError, setCatModalError] = useState<string | null>(null);
  const [catModalBusy, setCatModalBusy] = useState(false);

  // Failed image fallback tracking for individual links in runtime
  const [brokenImageIds, setBrokenImageIds] = useState<Record<string, boolean>>({});
  const [hoveredLinkId, setHoveredLinkId] = useState<string | null>(null);
  const [draggedLinkId, setDraggedLinkId] = useState<string | null>(null);
  const [dropTargetLinkId, setDropTargetLinkId] = useState<string | null>(null);
  const [reordering, setReordering] = useState(false);
  const reorderBusyRef = useRef(false);
  const pointerDragRef = useRef<{
    id: string;
    pointerId: number;
    x: number;
    y: number;
    active: boolean;
  } | null>(null);
  const suppressClickRef = useRef(false);

  const loadWorkspace = useCallback(async (preferredCategoryId?: string) => {
    setLoadError(null);
    try {
      const data = await listLinksWorkspace();
      setCategories(data.categories);
      setLinks(data.links);
      setSelectedCategoryId((curr) => {
        const candidate = preferredCategoryId ?? curr;
        if (candidate && data.categories.some((c) => c.id === candidate)) {
          return candidate;
        }
        return data.categories[0]?.id ?? '';
      });
    } catch (err) {
      setLoadError(toUserFriendlyError(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  // Escape key closes active modal cleanly
  useEffect(() => {
    if (!modal) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setModal(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [modal]);

  const selectedCategory = useMemo(
    () => categories.find((c) => c.id === selectedCategoryId) ?? categories[0] ?? null,
    [categories, selectedCategoryId]
  );

  const categoryLinks = useMemo(() => {
    if (!selectedCategory) return [];
    return links
      .filter((l) => l.categoryId === selectedCategory.id)
      .sort((a, b) => a.sortOrder - b.sortOrder);
  }, [links, selectedCategory]);

  const triggerBackgroundIconFetch = useCallback(
    (savedLink: SavedLink, force = false) => {
      void refreshLinkIcon(savedLink.id, force)
        .then((updated) => {
          setLinks((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
          setBrokenImageIds((prev) => {
            if (!prev[updated.id]) return prev;
            const next = { ...prev };
            delete next[updated.id];
            return next;
          });
        })
        .catch(() => {
          // Non-fatal: link stays saved cleanly with monogram fallback
        });
    },
    []
  );

  const openAddLinkModal = () => {
    const initialCat = selectedCategory?.id ?? categories[0]?.id ?? '';
    setFormCategoryId(initialCat);
    setFormName('');
    setFormUrl('');
    setFormError(null);
    setModalNewCatOpen(false);
    setModalNewCatName('');
    nameEditedManuallyRef.current = false;
    setModal({ kind: 'add_link' });
  };

  const openEditLinkModal = (link: SavedLink) => {
    setFormCategoryId(link.categoryId);
    setFormName(link.name);
    setFormUrl(link.url);
    setFormError(null);
    setModalNewCatOpen(false);
    setModalNewCatName('');
    nameEditedManuallyRef.current = true;
    setModal({ kind: 'edit_link', link });
  };

  const handleCreateCategoryInlineInModal = async () => {
    const trimmed = modalNewCatName.trim();
    if (!trimmed) {
      setFormError('Enter a name for the new category.');
      return;
    }
    setModalNewCatBusy(true);
    setFormError(null);
    try {
      const created = await createLinkCategory(trimmed);
      setCategories((prev) => [...prev, created]);
      setFormCategoryId(created.id);
      setModalNewCatName('');
      setModalNewCatOpen(false);
      onNotify?.('general', 'Category created.', created.name, {
        dedupeKey: `links:cat:${created.id}`,
        durationMs: 2400,
        recordInCentre: false,
      });
    } catch (err) {
      setFormError(toUserFriendlyError(err));
    } finally {
      setModalNewCatBusy(false);
    }
  };

  const handleCreateCategoryFromStrip = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = inlineNewCatName.trim();
    if (!trimmed) return;
    setInlineNewCatBusy(true);
    try {
      const created = await createLinkCategory(trimmed);
      await loadWorkspace(created.id);
      setInlineNewCatName('');
      setInlineNewCatOpen(false);
      onNotify?.('general', 'Category created.', created.name, {
        dedupeKey: `links:cat:${created.id}`,
        durationMs: 2400,
        recordInCentre: false,
      });
    } catch (err) {
      onNotify?.('warning', 'Could not create category.', toUserFriendlyError(err), {
        dedupeKey: 'links:cat:err',
        durationMs: 3600,
        recordInCentre: false,
      });
    } finally {
      setInlineNewCatBusy(false);
    }
  };

  const handleSaveLinkSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!modal || (modal.kind !== 'add_link' && modal.kind !== 'edit_link')) return;

    const cleanName = formName.trim();
    const urlIssue = validateLinkUrlClient(formUrl);
    if (!formCategoryId) {
      setFormError('Select a category first.');
      return;
    }
    if (!cleanName) {
      setFormError('Enter a website name (for example, GitHub or YouTube).');
      return;
    }
    if (urlIssue) {
      setFormError(urlIssue);
      return;
    }

    setFormBusy(true);
    setFormError(null);
    try {
      if (modal.kind === 'add_link') {
        const saved = await addSavedLink({
          categoryId: formCategoryId,
          name: cleanName,
          url: formUrl.trim(),
        });
        await loadWorkspace(saved.categoryId);
        setModal(null);
        onNotify?.('success', `Saved ${saved.name}.`, saved.domain, {
          dedupeKey: `links:saved:${saved.id}`,
          durationMs: 2600,
          recordInCentre: false,
        });
        if (saved.iconStatus !== 'ready' || !saved.iconDataUrl) {
          triggerBackgroundIconFetch(saved, false);
        }
      } else {
        const prevUrl = modal.link.url;
        const updated = await updateSavedLink({
          linkId: modal.link.id,
          categoryId: formCategoryId,
          name: cleanName,
          url: formUrl.trim(),
        });
        await loadWorkspace(updated.categoryId);
        setModal(null);
        onNotify?.('success', `Updated ${updated.name}.`, updated.domain, {
          dedupeKey: `links:updated:${updated.id}`,
          durationMs: 2400,
          recordInCentre: false,
        });
        if (updated.url !== prevUrl || updated.iconStatus !== 'ready' || !updated.iconDataUrl) {
          triggerBackgroundIconFetch(updated, updated.url !== prevUrl);
        }
      }
    } catch (err) {
      setFormError(toUserFriendlyError(err));
    } finally {
      setFormBusy(false);
    }
  };

  const handleConfirmDeleteLink = async () => {
    if (!modal || modal.kind !== 'delete_link') return;
    setFormBusy(true);
    try {
      const target = modal.link;
      await deleteSavedLink(target.id);
      await loadWorkspace(selectedCategoryId);
      setModal(null);
      onNotify?.('general', `Removed ${target.name}.`, 'Website deleted from Links.', {
        dedupeKey: `links:deleted:${target.id}`,
        durationMs: 2400,
        recordInCentre: false,
      });
    } catch (err) {
      onNotify?.('warning', 'Could not delete link.', toUserFriendlyError(err), {
        dedupeKey: 'links:delete:err',
        durationMs: 3600,
        recordInCentre: false,
      });
      setModal(null);
    } finally {
      setFormBusy(false);
    }
  };

  const handleConfirmRenameCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!modal || modal.kind !== 'rename_category') return;
    const trimmed = catRenameText.trim();
    if (!trimmed) {
      setCatModalError('Enter a category name.');
      return;
    }
    setCatModalBusy(true);
    setCatModalError(null);
    try {
      const renamed = await renameLinkCategory(modal.category.id, trimmed);
      await loadWorkspace(renamed.id);
      setModal(null);
      onNotify?.('success', 'Category renamed.', renamed.name, {
        dedupeKey: `links:cat:rename:${renamed.id}`,
        durationMs: 2200,
        recordInCentre: false,
      });
    } catch (err) {
      setCatModalError(toUserFriendlyError(err));
    } finally {
      setCatModalBusy(false);
    }
  };

  const handleConfirmDeleteCategory = async () => {
    if (!modal || modal.kind !== 'delete_category') return;
    const cat = modal.category;
    const count = links.filter((l) => l.categoryId === cat.id).length;
    setCatModalBusy(true);
    setCatModalError(null);
    try {
      const destinationId = count > 0 ? catMoveTargetId : null;
      await deleteLinkCategory(cat.id, destinationId);
      await loadWorkspace(destinationId ?? undefined);
      setModal(null);
      onNotify?.(
        'general',
        `Deleted ${cat.name}.`,
        count > 0 ? `Moved ${count} link${count === 1 ? '' : 's'} cleanly.` : 'Empty category removed.',
        {
          dedupeKey: `links:cat:del:${cat.id}`,
          durationMs: 2600,
          recordInCentre: false,
        }
      );
    } catch (err) {
      setCatModalError(toUserFriendlyError(err));
    } finally {
      setCatModalBusy(false);
    }
  };

  const handleOpenWebsite = async (link: SavedLink) => {
    try {
      await openExternalLink(link.url);
    } catch (err) {
      onNotify?.('warning', `Could not open ${link.name}.`, toUserFriendlyError(err), {
        dedupeKey: `links:open:${link.id}`,
        durationMs: 3600,
        recordInCentre: false,
      });
    }
  };

  const clearLinkDragState = () => {
    pointerDragRef.current = null;
    setDraggedLinkId(null);
    setDropTargetLinkId(null);
  };

  const linkAtPoint = (x: number, y: number): string | null => {
    const tile = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-link-id]');
    const id = tile?.dataset.linkId;
    return id && categoryLinks.some((link) => link.id === id) ? id : null;
  };

  const saveLinkOrder = async (sourceId: string, targetId: string) => {
    if (!selectedCategory || reorderBusyRef.current) return;
    const reordered = moveLinkToPosition(categoryLinks, sourceId, targetId);
    if (!reordered) return;

    const categoryId = selectedCategory.id;
    const previousOrder = new Map(categoryLinks.map((link) => [link.id, link.sortOrder]));
    const nextOrder = new Map(reordered.map((link, index) => [link.id, (index + 1) * 10]));
    reorderBusyRef.current = true;
    setReordering(true);
    setLinks((previous) => previous.map((link) =>
      nextOrder.has(link.id) ? { ...link, sortOrder: nextOrder.get(link.id)! } : link
    ));

    try {
      await reorderSavedLinks(categoryId, reordered.map((link) => link.id));
    } catch (err) {
      setLinks((previous) => previous.map((link) =>
        previousOrder.has(link.id) ? { ...link, sortOrder: previousOrder.get(link.id)! } : link
      ));
      onNotify?.('warning', 'Could not save website order.', toUserFriendlyError(err), {
        dedupeKey: 'links:reorder:error',
        durationMs: 3600,
        recordInCentre: false,
      });
    } finally {
      reorderBusyRef.current = false;
      setReordering(false);
    }
  };

  const handlePointerDown = (event: React.PointerEvent<HTMLButtonElement>, id: string) => {
    if (!event.isPrimary || event.button !== 0) return;
    suppressClickRef.current = false;
    if (categoryLinks.length < 2 || reorderBusyRef.current) return;
    pointerDragRef.current = {
      id, pointerId: event.pointerId, x: event.clientX, y: event.clientY, active: false,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLButtonElement>) => {
    const drag = pointerDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (!drag.active && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 6) return;
    if (!drag.active) {
      drag.active = true;
      suppressClickRef.current = true;
      setDraggedLinkId(drag.id);
    }
    const targetId = linkAtPoint(event.clientX, event.clientY);
    setDropTargetLinkId(targetId === drag.id ? null : targetId);
  };

  const handlePointerUp = (event: React.PointerEvent<HTMLButtonElement>) => {
    const drag = pointerDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const targetId = drag.active ? linkAtPoint(event.clientX, event.clientY) : null;
    const sourceId = drag.id;
    clearLinkDragState();
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    if (targetId && targetId !== sourceId) void saveLinkOrder(sourceId, targetId);
  };

  const handlePointerCancel = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (pointerDragRef.current?.pointerId === event.pointerId) clearLinkDragState();
  };

  const handleLinkKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, id: string) => {
    if (!event.altKey || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
    event.preventDefault();
    const index = categoryLinks.findIndex((link) => link.id === id);
    const direction = event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 1;
    const target = categoryLinks[index + direction];
    if (target) void saveLinkOrder(id, target.id);
  };

  const isIvory = theme === 'ivory';
  const logoTileWellBg = isIvory ? '#FFFFFF' : '#F4F1EA';
  const logoTileBorder = isIvory
    ? '1px solid rgba(21, 21, 21, 0.12)'
    : '1px solid rgba(242, 239, 230, 0.16)';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'clamp(18px, 2.2vw, 28px)' }}>
      {/* Editorial Header: LINKS. + + ADD LINK */}
      <header className="me-today-header">
        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
          <span className="type-caption" style={{ color: 'var(--ink-muted)' }}>
            {selectedCategory ? `${selectedCategory.name} · Personal library` : 'Personal library'}
          </span>
          <MaskedTypography
            text="LINKS."
            revealKey="links-workspace-heading"
            reduced={reducedMotion}
            as="h1"
            className="type-hero"
            style={{ margin: 0 }}
          />
        </div>

        <MeButton
          variant="primary"
          size="md"
          icon="add"
          data-testid="links-add-btn"
          onClick={openAddLinkModal}
          disabled={categories.length === 0}
        >
          ADD LINK
        </MeButton>
      </header>

      {/* Category Navigation & Restrained Category Controls */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '12px 18px',
          flexWrap: 'wrap',
          paddingBottom: '12px',
          borderBottom: '1px solid var(--border-hairline)',
        }}
      >
        <div
          role="tablist"
          aria-label="Link categories"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            flexWrap: 'wrap',
          }}
        >
          {categories.map((cat) => {
            const active = selectedCategory?.id === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                role="tab"
                aria-selected={active}
                data-testid={`links-cat-tab-${cat.id}`}
                onClick={() => setSelectedCategoryId(cat.id)}
                style={{
                  padding: '8px 15px',
                  borderRadius: 'var(--radius-button)',
                  border: active
                    ? '1px solid var(--ink-primary)'
                    : '1px solid var(--border-hairline)',
                  background: active ? 'var(--ink-primary)' : 'transparent',
                  color: active ? 'var(--ink-inverse)' : 'var(--ink-secondary)',
                  fontSize: '0.86rem',
                  fontWeight: active ? 700 : 500,
                  cursor: 'pointer',
                  transition: reducedMotion
                    ? 'none'
                    : 'background-color 140ms ease, color 140ms ease, border-color 140ms ease',
                }}
              >
                {cat.name}
              </button>
            );
          })}

          {inlineNewCatOpen ? (
            <form
              onSubmit={(e) => void handleCreateCategoryFromStrip(e)}
              style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
            >
              <input
                type="text"
                autoFocus
                aria-label="New category name"
                data-testid="links-inline-cat-input"
                value={inlineNewCatName}
                onChange={(e) => setInlineNewCatName(e.target.value)}
                placeholder="Category name…"
                style={{
                  padding: '7px 12px',
                  borderRadius: 'var(--radius-button)',
                  border: '1px solid var(--border-strong)',
                  background: 'var(--surface-sunken)',
                  fontSize: '0.84rem',
                  width: '148px',
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    setInlineNewCatOpen(false);
                    setInlineNewCatName('');
                  }
                }}
              />
              <MeButton
                type="submit"
                variant="secondary"
                size="sm"
                disabled={inlineNewCatBusy || !inlineNewCatName.trim()}
                data-testid="links-inline-cat-save"
              >
                Add
              </MeButton>
              <button
                type="button"
                aria-label="Cancel new category"
                onClick={() => {
                  setInlineNewCatOpen(false);
                  setInlineNewCatName('');
                }}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: 'var(--ink-muted)',
                  padding: '6px',
                  cursor: 'pointer',
                  display: 'inline-flex',
                }}
              >
                <MeIcon name="close" size={14} label="Cancel" />
              </button>
            </form>
          ) : (
            <button
              type="button"
              data-testid="links-new-cat-btn"
              onClick={() => setInlineNewCatOpen(true)}
              style={{
                padding: '7px 12px',
                borderRadius: 'var(--radius-button)',
                border: '1px dashed var(--border-strong)',
                background: 'transparent',
                color: 'var(--ink-muted)',
                fontSize: '0.82rem',
                fontWeight: 600,
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                cursor: 'pointer',
              }}
            >
              <MeIcon name="add" size={13} />
              <span>Category</span>
            </button>
          )}
        </div>

        {selectedCategory && (
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
            <button
              type="button"
              data-testid="links-rename-cat-btn"
              onClick={() => {
                setCatRenameText(selectedCategory.name);
                setCatModalError(null);
                setModal({ kind: 'rename_category', category: selectedCategory });
              }}
              style={{
                padding: '6px 10px',
                borderRadius: '10px',
                border: '1px solid var(--border-hairline)',
                background: 'transparent',
                color: 'var(--ink-secondary)',
                fontSize: '0.78rem',
                fontWeight: 600,
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                cursor: 'pointer',
              }}
            >
              <MeIcon name="edit" size={13} />
              <span>Rename</span>
            </button>
            <button
              type="button"
              data-testid="links-delete-cat-btn"
              disabled={categories.length <= 1}
              onClick={() => {
                const others = categories.filter((c) => c.id !== selectedCategory.id);
                setCatMoveTargetId(others[0]?.id ?? '');
                setCatModalError(null);
                setModal({ kind: 'delete_category', category: selectedCategory });
              }}
              style={{
                padding: '6px 10px',
                borderRadius: '10px',
                border: '1px solid var(--border-hairline)',
                background: 'transparent',
                color: categories.length <= 1 ? 'var(--ink-muted)' : 'var(--ink-secondary)',
                opacity: categories.length <= 1 ? 0.45 : 1,
                fontSize: '0.78rem',
                fontWeight: 600,
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                cursor: categories.length <= 1 ? 'not-allowed' : 'pointer',
              }}
            >
              <MeIcon name="trash" size={13} />
              <span>Delete</span>
            </button>
          </div>
        )}
      </div>

      {/* Saved Websites Shelf — Open Editorial Grid of Distinct Logo Containers */}
      {loading ? (
        <MeLoadingState label="Loading saved websites" />
      ) : loadError ? (
        <div
          role="alert"
          style={{
            padding: '20px',
            borderRadius: 'var(--radius-secondary)',
            border: '1px solid var(--me-vermilion)',
            background: 'var(--surface-elevated)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '16px',
            flexWrap: 'wrap',
          }}
        >
          <span className="type-body">{loadError}</span>
          <MeButton variant="secondary" size="sm" onClick={() => void loadWorkspace()}>
            Retry
          </MeButton>
        </div>
      ) : categoryLinks.length === 0 ? (
        <MeEmptyState
          title={`No websites in ${selectedCategory?.name ?? 'this category'} yet.`}
          actionLabel="Add Link"
          onAction={openAddLinkModal}
        />
      ) : (
        <ProgressiveReveal reduced={reducedMotion}>
          <div style={{
            display: 'flex', alignItems: 'center', justifyContent: 'space-between',
            gap: '12px', flexWrap: 'wrap', marginBottom: '16px',
            color: 'var(--ink-muted)', fontSize: '0.78rem',
          }}>
            <span>{categoryLinks.length} {categoryLinks.length === 1 ? 'website' : 'websites'}</span>
            {categoryLinks.length > 1 && (
              <span id="links-reorder-hint" title="Keyboard: focus a website and use Alt + arrow keys">
                Drag a website to reorder
              </span>
            )}
          </div>
          <div
            data-testid="links-grid"
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 148px), 148px))',
              gap: '22px 18px',
              alignItems: 'start',
            }}
          >
            {categoryLinks.map((link) => {
              const showRealIcon = Boolean(link.iconDataUrl) && !brokenImageIds[link.id];
              const badge = getFallbackMonogramBadge(link.domain, link.name);
              const isHovered = hoveredLinkId === link.id;
              const isDragging = draggedLinkId === link.id;
              const isDropTarget = dropTargetLinkId === link.id && !isDragging;
              return (
                <div
                  key={link.id}
                  data-testid={`link-item-${link.id}`}
                  data-link-id={link.id}
                  onMouseEnter={() => setHoveredLinkId(link.id)}
                  onMouseLeave={() => setHoveredLinkId((curr) => (curr === link.id ? null : curr))}
                  style={{
                    position: 'relative',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'flex-start',
                    padding: '10px',
                    minWidth: 0,
                    borderRadius: '16px',
                    cursor: isDragging ? 'grabbing' : 'default',
                    opacity: isDragging ? 0.46 : 1,
                    transform: isDropTarget && !reducedMotion ? 'translateY(-2px)' : 'none',
                    transition: reducedMotion
                      ? 'none'
                      : 'background-color 140ms ease, opacity 140ms ease, transform 140ms ease',
                    background:
                      isDropTarget || isHovered ? 'var(--surface-elevated)' : 'transparent',
                  }}
                >
                  {/* Hover / Focus-Visible Action Controls */}
                  <div
                    style={{
                      position: 'absolute',
                      top: 10,
                      right: 10,
                      display: 'inline-flex',
                      flexDirection: 'column',
                      gap: '5px',
                      opacity: isHovered && !draggedLinkId ? 1 : 0,
                      transition: reducedMotion ? 'none' : 'opacity 140ms ease',
                      zIndex: 2,
                    }}
                    className="me-link-tile-actions"
                  >
                    <button
                      type="button"
                      aria-label={`Edit ${link.name}`}
                      data-testid={`edit-link-${link.id}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        openEditLinkModal(link);
                      }}
                      style={{
                        width: 28,
                        height: 28,
                        borderRadius: '8px',
                        border: '1px solid var(--border-hairline)',
                        background: 'var(--surface-sunken)',
                        color: 'var(--ink-secondary)',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        cursor: 'pointer',
                      }}
                    >
                      <MeIcon name="edit" size={13} label={`Edit ${link.name}`} />
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete ${link.name}`}
                      data-testid={`delete-link-${link.id}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        setModal({ kind: 'delete_link', link });
                      }}
                      style={{
                        width: 28,
                        height: 28,
                        borderRadius: '8px',
                        border: '1px solid var(--border-hairline)',
                        background: 'var(--surface-sunken)',
                        color: 'var(--ink-secondary)',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        cursor: 'pointer',
                      }}
                    >
                      <MeIcon name="trash" size={13} label={`Delete ${link.name}`} />
                    </button>
                  </div>

                  {/* Clickable Website Launcher */}
                  <m.button
                    type="button"
                    data-testid={`open-link-${link.id}`}
                    aria-label={`Open ${link.name}`}
                    aria-describedby={categoryLinks.length > 1 ? 'links-reorder-hint' : undefined}
                    aria-keyshortcuts="Alt+ArrowLeft Alt+ArrowRight Alt+ArrowUp Alt+ArrowDown"
                    draggable={false}
                    onDragStart={(event) => event.preventDefault()}
                    onPointerDown={(event) => handlePointerDown(event, link.id)}
                    onPointerMove={handlePointerMove}
                    onPointerUp={handlePointerUp}
                    onPointerCancel={handlePointerCancel}
                    onLostPointerCapture={handlePointerCancel}
                    onKeyDown={(event) => handleLinkKeyDown(event, link.id)}
                    whileTap={reducedMotion || draggedLinkId ? undefined : { scale: 0.985 }}
                    transition={ME_TRANSITION.snap}
                    onClick={(event) => {
                      if (event.detail !== 0 && suppressClickRef.current) {
                        suppressClickRef.current = false;
                        return;
                      }
                      void handleOpenWebsite(link);
                    }}
                    style={{
                      width: '100%',
                      padding: 0,
                      border: 'none',
                      background: 'transparent',
                      textAlign: 'left',
                      cursor: isDragging ? 'grabbing' : categoryLinks.length > 1 ? 'grab' : 'pointer',
                      touchAction: 'none',
                      userSelect: 'none',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'flex-start',
                      gap: '12px',
                    }}
                  >
                    {/* Dedicated Rounded-Square Logo Container */}
                    <div
                      data-testid={`link-logo-${link.id}`}
                      style={{
                        width: 84,
                        height: 84,
                        borderRadius: '19px',
                        padding: showRealIcon ? '14px' : 0,
                        background: showRealIcon ? logoTileWellBg : badge.bg,
                        border: logoTileBorder,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        overflow: 'hidden',
                        boxSizing: 'border-box',
                      }}
                    >
                      {showRealIcon && link.iconDataUrl ? (
                        <img
                          src={link.iconDataUrl}
                          alt={`${link.name} logo`}
                          draggable={false}
                          onError={() =>
                            setBrokenImageIds((prev) => ({ ...prev, [link.id]: true }))
                          }
                          style={{
                            width: '100%',
                            height: '100%',
                            objectFit: 'contain',
                            display: 'block',
                          }}
                        />
                      ) : (
                        <span
                          className="type-wordmark"
                          style={{
                            fontSize: '1.65rem',
                            color: badge.ink,
                            lineHeight: 1,
                          }}
                        >
                          {badge.letter}
                        </span>
                      )}
                    </div>

                    {/* Website Information */}
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', minWidth: 0, width: '100%' }}>
                      <span
                        className="type-body"
                        style={{
                          fontWeight: 600,
                          fontSize: '0.98rem',
                          color: 'var(--ink-primary)',
                          lineHeight: 1.25,
                          wordBreak: 'break-word',
                        }}
                      >
                        {link.name}
                      </span>
                      <span
                        style={{
                          fontFamily: 'var(--font-mono)',
                          fontSize: '0.73rem',
                          color: 'var(--ink-muted)',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                          maxWidth: '100%',
                        }}
                      >
                        {link.domain}
                      </span>
                    </div>
                  </m.button>
                </div>
              );
            })}
          </div>
        </ProgressiveReveal>
      )}

      {/* Modal Portal for Add / Edit / Delete / Category Actions */}
      {modal &&
        createPortal(
          <div
            style={{
              position: 'fixed',
              inset: 0,
              background: 'var(--drawer-scrim)',
              backdropFilter: 'blur(6px)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '20px',
              zIndex: 'var(--z-modal)' as unknown as number,
            }}
            onClick={() => setModal(null)}
          >
            <div
              role="dialog"
              aria-modal="true"
              data-testid="links-modal"
              onClick={(e) => e.stopPropagation()}
              style={{ width: '100%', maxWidth: '460px' }}
            >
              <DialogMotionSurface open={Boolean(modal)} reduced={reducedMotion}>
                <div
                  style={{
                    background: 'var(--surface-elevated)',
                    border: '1px solid var(--border-strong)',
                    borderRadius: 'var(--radius-major)',
                    padding: '24px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '18px',
                    boxShadow: '0 24px 60px rgba(0, 0, 0, 0.35)',
                  }}
                >
                  {/* ADD OR EDIT LINK FORM */}
                  {(modal.kind === 'add_link' || modal.kind === 'edit_link') && (
                    <form
                      noValidate
                      onSubmit={(e) => void handleSaveLinkSubmit(e)}
                      style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}
                    >
                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          gap: '12px',
                        }}
                      >
                        <h2 className="type-section" style={{ margin: 0, fontSize: '1.2rem' }}>
                          {modal.kind === 'add_link' ? 'Add Link' : 'Edit Link'}
                        </h2>
                        <button
                          type="button"
                          aria-label="Close"
                          onClick={() => setModal(null)}
                          style={{
                            background: 'transparent',
                            border: 'none',
                            color: 'var(--ink-muted)',
                            cursor: 'pointer',
                            padding: 4,
                            display: 'inline-flex',
                          }}
                        >
                          <MeIcon name="close" size={16} label="Close" />
                        </button>
                      </div>

                      {/* FIELD 01 — CATEGORY */}
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                        <div
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                          }}
                        >
                          <span className="type-label" style={{ color: 'var(--ink-secondary)' }}>
                            Category
                          </span>
                          <button
                            type="button"
                            data-testid="modal-toggle-new-cat"
                            onClick={() => setModalNewCatOpen((o) => !o)}
                            style={{
                              background: 'transparent',
                              border: 'none',
                              color: 'var(--accent-action)',
                              fontSize: '0.78rem',
                              fontWeight: 700,
                              cursor: 'pointer',
                              padding: 0,
                            }}
                          >
                            {modalNewCatOpen ? 'Use existing' : '+ New category'}
                          </button>
                        </div>

                        {modalNewCatOpen ? (
                          <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                            <input
                              type="text"
                              autoFocus
                              data-testid="modal-new-cat-input"
                              placeholder="Enter category name…"
                              value={modalNewCatName}
                              onChange={(e) => setModalNewCatName(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  void handleCreateCategoryInlineInModal();
                                }
                              }}
                              style={{
                                flex: 1,
                                background: 'var(--surface-sunken)',
                                color: 'var(--ink-primary)',
                                border: '1px solid var(--border-strong)',
                                borderRadius: 'var(--radius-secondary)',
                                padding: '10px 12px',
                                fontSize: '0.875rem',
                              }}
                            />
                            <MeButton
                              type="button"
                              variant="secondary"
                              size="sm"
                              disabled={modalNewCatBusy}
                              onClick={() => void handleCreateCategoryInlineInModal()}
                              data-testid="modal-new-cat-create-btn"
                            >
                              Create
                            </MeButton>
                          </div>
                        ) : (
                          <MeSelect
                            label=""
                            value={formCategoryId}
                            onChange={setFormCategoryId}
                            options={categories.map((c) => ({ value: c.id, label: c.name }))}
                          />
                        )}
                      </div>

                      {/* FIELD 02 — WEBSITE NAME */}
                      <MeTextInput
                        label="Website Name"
                        data-testid="link-name-input"
                        placeholder="YouTube, GitHub, LinkedIn…"
                        value={formName}
                        onChange={(e) => {
                          nameEditedManuallyRef.current = e.target.value.trim().length > 0;
                          setFormName(e.target.value);
                        }}
                      />

                      {/* FIELD 03 — WEBSITE URL */}
                      <MeTextInput
                        label="Website URL"
                        type="url"
                        data-testid="link-url-input"
                        placeholder="https://www.youtube.com"
                        value={formUrl}
                        autoFocus={modal.kind === 'add_link'}
                        onChange={(e) => {
                          const nextUrl = e.target.value;
                          setFormUrl(nextUrl);
                          setFormError(null);
                          if (!nameEditedManuallyRef.current) {
                            const suggested = suggestWebsiteNameFromUrl(nextUrl);
                            if (suggested) setFormName(suggested);
                          }
                        }}
                        hint="Press Enter to save and retrieve website logo automatically."
                      />

                      {formError && (
                        <div
                          role="alert"
                          data-testid="link-form-error"
                          style={{
                            padding: '10px 12px',
                            borderRadius: '10px',
                            border: '1px solid var(--me-vermilion)',
                            background: 'var(--notif-tint-vermilion)',
                            color: 'var(--ink-primary)',
                            fontSize: '0.84rem',
                          }}
                        >
                          {formError}
                        </div>
                      )}

                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'flex-end',
                          gap: '10px',
                          marginTop: '4px',
                        }}
                      >
                        <MeButton variant="secondary" size="md" onClick={() => setModal(null)}>
                          Cancel
                        </MeButton>
                        <MeButton
                          type="submit"
                          variant="primary"
                          size="md"
                          disabled={formBusy}
                          data-testid="link-save-submit-btn"
                        >
                          {formBusy
                            ? 'Saving…'
                            : modal.kind === 'add_link'
                              ? 'Save Link'
                              : 'Save Changes'}
                        </MeButton>
                      </div>
                    </form>
                  )}

                  {/* DELETE LINK CONFIRMATION */}
                  {modal.kind === 'delete_link' && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                      <h2 className="type-section" style={{ margin: 0, fontSize: '1.18rem' }}>
                        Remove "{modal.link.name}"?
                      </h2>
                      <p className="type-caption" style={{ margin: 0, color: 'var(--ink-secondary)' }}>
                        This deletes <span style={{ fontFamily: 'var(--font-mono)' }}>{modal.link.domain}</span> from your Links library.
                      </p>
                      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
                        <MeButton variant="secondary" size="md" onClick={() => setModal(null)}>
                          Cancel
                        </MeButton>
                        <MeButton
                          variant="primary"
                          size="md"
                          disabled={formBusy}
                          data-testid="confirm-delete-link-btn"
                          onClick={() => void handleConfirmDeleteLink()}
                        >
                          {formBusy ? 'Removing…' : 'Delete Link'}
                        </MeButton>
                      </div>
                    </div>
                  )}

                  {/* RENAME CATEGORY MODAL */}
                  {modal.kind === 'rename_category' && (
                    <form
                      noValidate
                      onSubmit={(e) => void handleConfirmRenameCategory(e)}
                      style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}
                    >
                      <h2 className="type-section" style={{ margin: 0, fontSize: '1.18rem' }}>
                        Rename Category
                      </h2>
                      <MeTextInput
                        label="Category Name"
                        autoFocus
                        data-testid="rename-category-input"
                        value={catRenameText}
                        onChange={(e) => {
                          setCatRenameText(e.target.value);
                          setCatModalError(null);
                        }}
                      />
                      {catModalError && (
                        <div
                          role="alert"
                          style={{
                            padding: '10px 12px',
                            borderRadius: '10px',
                            border: '1px solid var(--me-vermilion)',
                            background: 'var(--notif-tint-vermilion)',
                            fontSize: '0.84rem',
                          }}
                        >
                          {catModalError}
                        </div>
                      )}
                      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
                        <MeButton variant="secondary" size="md" onClick={() => setModal(null)}>
                          Cancel
                        </MeButton>
                        <MeButton
                          type="submit"
                          variant="primary"
                          size="md"
                          disabled={catModalBusy}
                          data-testid="rename-category-submit-btn"
                        >
                          {catModalBusy ? 'Saving…' : 'Rename'}
                        </MeButton>
                      </div>
                    </form>
                  )}

                  {/* DELETE CATEGORY MODAL (SAFE MOVE-ON-DELETE WHEN NON-EMPTY) */}
                  {modal.kind === 'delete_category' && (() => {
                    const count = links.filter((l) => l.categoryId === modal.category.id).length;
                    const others = categories.filter((c) => c.id !== modal.category.id);
                    return (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                        <h2 className="type-section" style={{ margin: 0, fontSize: '1.18rem' }}>
                          Delete "{modal.category.name}"?
                        </h2>
                        {count > 0 ? (
                          <>
                            <p className="type-caption" style={{ margin: 0, color: 'var(--ink-secondary)' }}>
                              This category contains {count} saved {count === 1 ? 'link' : 'links'}. Choose where to move them before deleting this category:
                            </p>
                            <MeSelect
                              label="Move links to"
                              value={catMoveTargetId}
                              onChange={setCatMoveTargetId}
                              options={others.map((c) => ({ value: c.id, label: c.name }))}
                            />
                          </>
                        ) : (
                          <p className="type-caption" style={{ margin: 0, color: 'var(--ink-secondary)' }}>
                            This empty category will be permanently removed.
                          </p>
                        )}
                        {catModalError && (
                          <div
                            role="alert"
                            style={{
                              padding: '10px 12px',
                              borderRadius: '10px',
                              border: '1px solid var(--me-vermilion)',
                              background: 'var(--notif-tint-vermilion)',
                              fontSize: '0.84rem',
                            }}
                          >
                            {catModalError}
                          </div>
                        )}
                        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
                          <MeButton variant="secondary" size="md" onClick={() => setModal(null)}>
                            Cancel
                          </MeButton>
                          <MeButton
                            variant="primary"
                            size="md"
                            disabled={catModalBusy}
                            data-testid="confirm-delete-category-btn"
                            onClick={() => void handleConfirmDeleteCategory()}
                          >
                            {catModalBusy
                              ? 'Deleting…'
                              : count > 0
                                ? 'Move Links & Delete'
                                : 'Delete Category'}
                          </MeButton>
                        </div>
                      </div>
                    );
                  })()}
                </div>
              </DialogMotionSurface>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
