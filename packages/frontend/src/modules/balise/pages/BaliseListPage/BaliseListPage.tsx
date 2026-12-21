import React, { useState, useMemo, useCallback, useEffect, useRef } from 'react';
import { useMediaQuery } from '@mui/material';
import { useNavigate } from 'react-router-dom';
import { Routes } from '../../../../constants/Routes';
import { Box, Alert, Button, Paper, LinearProgress, CircularProgress, IconButton } from '@mui/material';
import { Add, Build } from '@mui/icons-material';
import { BaliseSearch } from './BaliseSearch';
import { SectionFilter } from './SectionFilter';
import { VirtualBaliseTable } from './VirtualBaliseTable';
import { BulkActionsBar } from './BulkActionsBar';
import { BulkDeleteDialogs } from '../../components/ConfirmDialog/BulkDeleteDialogs';
import { DownloadBaliseDialog } from '../../components/ConfirmDialog/DownloadBaliseDialog';
import { DeleteBaliseDialog } from '../../components/ConfirmDialog/DeleteBaliseDialog';
import { UnlockBaliseDialog } from '../../components/ConfirmDialog/UnlockBaliseDialog';
import { LockBaliseDialog } from '../../components/ConfirmDialog/LockBaliseDialog';
import { useBulkDelete } from './useBulkDelete';
import { useBaliseLocking } from '../../hooks/useBaliseLocking';
import { useBaliseStore, type BaliseWithHistory } from '../../store/baliseStore';
import { useSectionStore } from '../../store/sectionStore';
import { getRangesForSectionPrefix } from '../../utils/baliseValidation';
import { scheduleBaliseDownloads } from '../../utils/baliseDownload';
import { canUnlockBalises } from '../../utils/balisePermissions';
import { useBalisePermissions } from '../../contexts/BalisePermissionsContext';
import { BalisePermissionGuard } from '../../components/BalisePermissionGuard';
import { AlertContainer } from '../../../../components/AlertContainer/AlertContainer';
import { AppWideAlertMessage } from '../../../../constants/AlertMessages';

const SELECTED_SECTIONS_STORAGE_KEY = 'baliseSelectedSections';

const loadSelectedSections = (): string[] => {
  try {
    const parsed = JSON.parse(sessionStorage.getItem(SELECTED_SECTIONS_STORAGE_KEY) ?? '[]');
    return Array.isArray(parsed) && parsed.every((s) => typeof s === 'string') ? parsed : [];
  } catch {
    return [];
  }
};

export const BaliseListPage: React.FC = () => {
  const navigate = useNavigate();
  const [searchTerm, setSearchTerm] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [selectedSections, setSelectedSections] = useState<string[]>(loadSelectedSections);
  const [selectedItems, setSelectedItems] = useState<string[]>([]);
  const [isDownloading, setIsDownloading] = useState(false);
  const [downloadDialogOpen, setDownloadDialogOpen] = useState(false);
  const [baliseToDownload, setBaliseToDownload] = useState<BaliseWithHistory | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [baliseToDelete, setBaliseToDelete] = useState<BaliseWithHistory | null>(null);
  const [contextActionError, setContextActionError] = useState<string | null>(null);
  const [bulkLockDialogOpen, setBulkLockDialogOpen] = useState(false);
  const [isBulkLocking, setIsBulkLocking] = useState(false);
  const [bulkUnlockDialogOpen, setBulkUnlockDialogOpen] = useState(false);
  const [isBulkUnlocking, setIsBulkUnlocking] = useState(false);
  const hasLoadedRef = useRef(false);

  // Permissions
  const { permissions } = useBalisePermissions();

  // Section store
  const { sections: sectionOptions, fetchSections: fetchSectionOptions, error: sectionError } = useSectionStore();

  // Balise store state and actions
  const {
    balises,
    pagination,
    isInitialLoading,
    isBackgroundLoading,
    error,
    fetchBalises,
    loadMoreBalises,
    refreshBalise,
    clearCache,
    deleteBalise,
    bulkLockBalises,
    bulkUnlockBalises,
  } = useBaliseStore();

  // Lock/unlock handling
  const {
    lockDialogOpen,
    unlockDialogOpen,
    baliseToLock,
    baliseToUnlock,
    isLocking,
    lockingBaliseId,
    handleLockToggle,
    handleLockConfirm,
    handleUnlockConfirm,
    handleLockCancel,
    handleUnlockCancel,
  } = useBaliseLocking({
    currentUserUid: permissions?.currentUserUid,
    onSuccess: async (secondaryId) => {
      await refreshBalise(secondaryId);
    },
    onError: (errorMsg) => setContextActionError(errorMsg),
  });

  // Load section options on mount
  useEffect(() => {
    if (permissions?.canRead) {
      fetchSectionOptions();
    }
  }, [fetchSectionOptions, permissions?.canRead]);

  useEffect(() => {
    if (selectedSections.length === 0) {
      sessionStorage.removeItem(SELECTED_SECTIONS_STORAGE_KEY);
    } else {
      sessionStorage.setItem(SELECTED_SECTIONS_STORAGE_KEY, JSON.stringify(selectedSections));
    }
  }, [selectedSections]);

  // Drop restored selections whose section no longer exists
  useEffect(() => {
    if (sectionOptions.length === 0) return;
    setSelectedSections((prev) => {
      const valid = prev.filter((key) => sectionOptions.some((s) => s.key === key));
      return valid.length === prev.length ? prev : valid;
    });
  }, [sectionOptions]);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchTerm.trim()), 500);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  // Load initial data based on section selection and search
  const loadInitialData = useCallback(
    async (background = false) => {
      // Restored selection can't be resolved to ID ranges until sections have loaded
      if (selectedSections.length > 0 && sectionOptions.length === 0) return;
      clearCache(); // Always clear cache before loading new data set
      const search = debouncedSearch || undefined;
      if (selectedSections.length === 0) {
        // Load all data if no section is selected
        await fetchBalises({ limit: 200, page: 1, search }, background);
      } else {
        // Get all selected section ranges
        const selectedSectionDetails = sectionOptions.filter((section) => selectedSections.includes(section.key));
        const idMins: number[] = [];
        const idMaxes: number[] = [];
        for (const s of selectedSectionDetails) {
          const ranges = getRangesForSectionPrefix(s.sectionPrefix);
          for (const r of ranges) {
            idMins.push(r.min);
            idMaxes.push(r.max);
          }
        }
        const filter = {
          id_min: idMins,
          id_max: idMaxes,
          limit: 200,
          page: 1,
          search,
        };
        await fetchBalises(filter, background);
      }
      hasLoadedRef.current = true;
    },
    [selectedSections, fetchBalises, sectionOptions, clearCache, debouncedSearch],
  );

  // Bulk delete functionality
  const {
    deleteDialogOpen,
    deleteProgress,
    deleteResult,
    handleBulkDelete,
    handleDeleteConfirm,
    handleDeleteCancel,
    handleRetryFailed,
    handleCloseResult,
  } = useBulkDelete(selectedItems, balises, () => setSelectedItems([]));

  // Refresh on close to fix pagination
  const handleCloseResultAndRefresh = useCallback(() => {
    const deletedAny = (deleteResult?.successCount ?? 0) > 0;
    handleCloseResult();
    if (deletedAny && permissions?.canRead) loadInitialData();
  }, [deleteResult, handleCloseResult, loadInitialData, permissions?.canRead]);

  // Initial data load and re-load on section change
  useEffect(() => {
    if (permissions?.canRead) {
      // Background after the first load, otherwise the full-page spinner unmounts the search field
      loadInitialData(hasLoadedRef.current);
    }
  }, [loadInitialData, permissions?.canRead]); // Re-runs when section selection or search changes

  // Check for recently edited balise and refresh it
  useEffect(() => {
    const editedBaliseId = sessionStorage.getItem('editedBaliseId');
    if (editedBaliseId) {
      sessionStorage.removeItem('editedBaliseId');
      refreshBalise(parseInt(editedBaliseId, 10));
    }
  }, [refreshBalise]);

  const handleBulkUpload = useCallback(() => {
    navigate(Routes.BALISE_BULK_UPLOAD);
  }, [navigate]);

  const handleAddSection = useCallback(() => {
    navigate(Routes.BALISE_SECTION_MANAGEMENT);
  }, [navigate]);

  const isCompact = useMediaQuery('(max-width:1360px)');

  const handleRowClick = useCallback(
    (row: BaliseWithHistory) => {
      sessionStorage.setItem('editedBaliseId', row.secondaryId.toString());
      navigate(`${Routes.BALISE}/${row.secondaryId}`);
    },
    [navigate],
  );

  const handleEditClick = useCallback(
    (row: BaliseWithHistory) => {
      sessionStorage.setItem('editedBaliseId', row.secondaryId.toString());
      navigate(`${Routes.BALISE}/${row.secondaryId}`);
    },
    [navigate],
  );

  // Search is applied server-side so unloaded pages are included
  const filteredData = balises;

  const handleDelete = useCallback((row: BaliseWithHistory) => {
    setBaliseToDelete(row);
  }, []);

  const handleDeleteConfirmSingle = useCallback(async () => {
    if (!baliseToDelete) return;

    setIsDeleting(true);
    setContextActionError(null);

    try {
      await deleteBalise(baliseToDelete.secondaryId);
      setBaliseToDelete(null);
    } catch (err) {
      setContextActionError(err instanceof Error ? err.message : 'Poistaminen epäonnistui');
      console.error('Delete failed:', err);
    } finally {
      setIsDeleting(false);
    }
  }, [baliseToDelete, deleteBalise]);

  const handleDownload = useCallback((row: BaliseWithHistory) => {
    setBaliseToDownload(row);
    setDownloadDialogOpen(true);
  }, []);

  const handleLoadHistory = useCallback(
    async (id: string) => {
      const balise = balises.find((b) => b.id === id);
      if (balise) {
        await refreshBalise(balise.secondaryId);
      }
    },
    [balises, refreshBalise],
  );

  // Selection handlers
  const handleSelectItem = useCallback((id: string) => {
    setSelectedItems((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  }, []);

  const handleSelectAll = useCallback(() => {
    const allIds = filteredData.map((item) => item.id);
    setSelectedItems((prev) => (prev.length === allIds.length ? [] : allIds));
  }, [filteredData]);

  // Calculate already locked count for bulk lock dialog
  const alreadyLockedCount = useMemo(() => {
    const selectedBalises = balises.filter((b) => selectedItems.includes(b.id));
    return selectedBalises.filter((b) => b.locked).length;
  }, [balises, selectedItems]);

  // Check if all selected balises are locked by current user (for showing unlock button)
  const allSelectedLocked = useMemo(() => {
    if (selectedItems.length === 0) return false;
    const selectedBalises = balises.filter((b) => selectedItems.includes(b.id));
    return canUnlockBalises(selectedBalises, permissions?.currentUserUid, permissions?.canUnlockOthers);
  }, [balises, selectedItems, permissions?.currentUserUid, permissions?.canUnlockOthers]);

  // Other bulk actions
  const handleBulkLock = useCallback(() => {
    if (selectedItems.length > 0) {
      setBulkLockDialogOpen(true);
    }
  }, [selectedItems]);

  const handleBulkLockConfirm = useCallback(
    async (lockReason: string) => {
      try {
        setIsBulkLocking(true);
        const selectedBalises = balises.filter((b) => selectedItems.includes(b.id));
        const baliseIds = selectedBalises.map((b) => b.secondaryId);

        await bulkLockBalises(baliseIds, lockReason);

        setBulkLockDialogOpen(false);
        setSelectedItems([]);
      } catch (error) {
        console.error('Error bulk locking balises:', error);
        setContextActionError(error instanceof Error ? error.message : 'Lukitseminen epäonnistui');
      } finally {
        setIsBulkLocking(false);
      }
    },
    [selectedItems, balises, bulkLockBalises],
  );

  const handleBulkLockCancel = useCallback(() => {
    setBulkLockDialogOpen(false);
  }, []);

  const handleBulkUnlock = useCallback(() => {
    if (selectedItems.length > 0) {
      setBulkUnlockDialogOpen(true);
    }
  }, [selectedItems]);

  const handleBulkUnlockConfirm = useCallback(async () => {
    try {
      setIsBulkUnlocking(true);
      const selectedBalises = balises.filter((b) => selectedItems.includes(b.id));
      const baliseIds = selectedBalises.map((b) => b.secondaryId);

      await bulkUnlockBalises(baliseIds);

      setBulkUnlockDialogOpen(false);
      setSelectedItems([]);
    } catch (error) {
      console.error('Error bulk unlocking balises:', error);
      setContextActionError(error instanceof Error ? error.message : 'Lukituksen avaaminen epäonnistui');
    } finally {
      setIsBulkUnlocking(false);
    }
  }, [selectedItems, balises, bulkUnlockBalises]);

  const handleBulkUnlockCancel = useCallback(() => {
    setBulkUnlockDialogOpen(false);
  }, []);

  const handleBulkDownload = useCallback(() => {
    const selectedBalises = balises.filter((b) => selectedItems.includes(b.id));
    if (selectedBalises.length === 0) {
      console.warn('No balises selected for download');
      return;
    }
    setDownloadDialogOpen(true);
  }, [selectedItems, balises]);

  const handleDownloadConfirm = useCallback(async () => {
    try {
      setIsDownloading(true);

      if (baliseToDownload) {
        // Single download from context menu
        await scheduleBaliseDownloads([{ secondaryId: baliseToDownload.secondaryId }]);
        setBaliseToDownload(null);
      } else {
        // Bulk download from selection
        const selectedBalises = balises.filter((b) => selectedItems.includes(b.id));
        const baliseData = selectedBalises.map((b) => ({ secondaryId: b.secondaryId }));
        await scheduleBaliseDownloads(baliseData);
        setSelectedItems([]);
      }

      setDownloadDialogOpen(false);
    } catch (error) {
      console.error('Error downloading files:', error);
    } finally {
      setIsDownloading(false);
    }
  }, [selectedItems, balises, baliseToDownload]);

  const handleDownloadCancel = useCallback(() => {
    setDownloadDialogOpen(false);
    setBaliseToDownload(null);
  }, []);

  // Initial loading state
  if (isInitialLoading) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '400px' }}>
        <CircularProgress size={40} />
      </Box>
    );
  }

  // Error handling for initial load
  if (error && balises.length === 0) {
    return (
      <Box sx={{ p: 3 }}>
        <Alert severity="error" sx={{ mb: 2 }}>
          {error}
        </Alert>
        <Button variant="contained" onClick={() => loadInitialData()}>
          Yritä uudelleen
        </Button>
      </Box>
    );
  }

  return (
    <BalisePermissionGuard requiredPermission="canRead">
      <Box
        sx={{
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          padding: 0,
          mt: 1,
          mb: 1,
          overflow: 'hidden',
          minHeight: 0, // Allows flex children to shrink below content size
        }}
      >
        {isBackgroundLoading && (
          <LinearProgress sx={{ position: 'absolute', top: 0, left: 0, right: 0, zIndex: 1000 }} />
        )}
        {/* TEMPORARY NOTIFICATION BANNER - remove manually later */}
        {AppWideAlertMessage && <AlertContainer message={AppWideAlertMessage} severity="error" />}
        {/* TEMPORARY NOTIFICATION BANNER - remove manually later */}
        {permissions?.canWrite && (
          <Alert severity="warning" sx={{ mb: 1 }}>
            <div>Toistaiseksi pidetään myös Sovelia rinnakkaisena varatietolähteenä.</div>
            <div>Huolehdithan, että sanomat ovat ajan tasalla molemmissa!</div>
          </Alert>
        )}
        {sectionError && (
          <Alert severity="error" sx={{ mb: 1 }}>
            {sectionError}
          </Alert>
        )}
        {error && balises.length > 0 && (
          <Alert severity="warning" sx={{ mb: 1 }}>
            {error}
          </Alert>
        )}
        {contextActionError && (
          <Alert severity="error" sx={{ mb: 1 }} onClose={() => setContextActionError(null)}>
            {contextActionError}
          </Alert>
        )}
        <Paper
          sx={{
            p: 1,
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            mb: 1,
            gap: 1,
            flexShrink: 0,
            position: 'relative',
            zIndex: 10,
          }}
          variant="outlined"
        >
          {/* Left side: Search, Filter, and Section Edit button */}
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <Box sx={{ minWidth: '200px' }}>
              <BaliseSearch searchTerm={searchTerm} onSearchChange={setSearchTerm} />
            </Box>
            <Box sx={{ minWidth: '200px' }}>
              <SectionFilter
                sections={sectionOptions}
                selectedSections={selectedSections}
                onSectionsSelect={setSelectedSections}
              />
            </Box>
            {permissions?.canManageSections &&
              (isCompact ? (
                <IconButton
                  id="section-edit-button"
                  onClick={handleAddSection}
                  size="small"
                  color="secondary"
                  aria-label="Muokkaa JKV-rataosia"
                  title="Muokkaa JKV-rataosia"
                >
                  <Build fontSize="small" />
                </IconButton>
              ) : (
                <Button
                  id="section-edit-button"
                  onClick={handleAddSection}
                  size="small"
                  variant="outlined"
                  color="secondary"
                  startIcon={<Build fontSize="small" />}
                  aria-label="Muokkaa JKV-rataosia"
                >
                  Muokkaa JKV-rataosia
                </Button>
              ))}
          </Box>

          {/* Right side: Add button */}
          {permissions?.canWrite && (
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              {isCompact ? (
                <IconButton
                  id="bulk-upload-button"
                  onClick={handleBulkUpload}
                  size="small"
                  color="primary"
                  aria-label="Lisää sanomia"
                  title="Lisää sanomia"
                >
                  <Add fontSize="small" />
                </IconButton>
              ) : (
                <Button
                  id="bulk-upload-button"
                  onClick={handleBulkUpload}
                  size="small"
                  variant="contained"
                  color="primary"
                  startIcon={<Add fontSize="small" />}
                  aria-label="Lisää sanomia"
                >
                  Lisää sanomia
                </Button>
              )}
            </Box>
          )}
        </Paper>

        {/* Bulk selection actions - shown when items are selected with animation */}
        <BulkActionsBar
          selectedCount={selectedItems.length}
          canWrite={permissions?.canWrite}
          canDelete={permissions?.canDelete}
          allSelectedLocked={allSelectedLocked}
          onBulkDownload={handleBulkDownload}
          onBulkLock={handleBulkLock}
          onBulkUnlock={handleBulkUnlock}
          onBulkDelete={handleBulkDelete}
        />

        <Paper
          variant="outlined"
          sx={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0, overflow: 'hidden' }}
        >
          <VirtualBaliseTable
            items={filteredData}
            hasNextPage={pagination?.hasNextPage ?? false}
            isBackgroundLoading={isBackgroundLoading}
            selectedItems={selectedItems}
            onRowClick={handleRowClick}
            onEditClick={handleEditClick}
            onLockToggle={handleLockToggle}
            onDelete={handleDelete}
            onDownload={handleDownload}
            onSelectAll={handleSelectAll}
            onSelectItem={handleSelectItem}
            onLoadHistory={handleLoadHistory}
            lockingBaliseId={lockingBaliseId ?? undefined}
            permissions={permissions ?? undefined}
            loadMoreItems={loadMoreBalises}
            totalCount={pagination?.totalCount ?? filteredData.length}
          />
        </Paper>

        <BulkDeleteDialogs
          selectedCount={selectedItems.length}
          deleteDialogOpen={deleteDialogOpen}
          deleteProgress={deleteProgress}
          deleteResult={deleteResult}
          onDeleteConfirm={handleDeleteConfirm}
          onDeleteCancel={handleDeleteCancel}
          onRetryFailed={handleRetryFailed}
          onCloseResult={handleCloseResultAndRefresh}
        />

        <DownloadBaliseDialog
          open={downloadDialogOpen}
          baliseToDownload={baliseToDownload}
          selectedItems={selectedItems}
          balises={balises}
          loading={isDownloading}
          onConfirm={handleDownloadConfirm}
          onCancel={handleDownloadCancel}
        />

        {/* Single-item Delete Confirmation Dialog */}
        <DeleteBaliseDialog
          open={baliseToDelete !== null}
          secondaryId={baliseToDelete?.secondaryId}
          loading={isDeleting}
          onConfirm={handleDeleteConfirmSingle}
          onCancel={() => setBaliseToDelete(null)}
        />

        {/* Single-item Lock Reason Dialog */}
        <LockBaliseDialog
          open={lockDialogOpen}
          baliseId={baliseToLock?.secondaryId}
          loading={isLocking}
          onConfirm={handleLockConfirm}
          onCancel={handleLockCancel}
        />

        {/* Bulk Lock Reason Dialog */}
        <LockBaliseDialog
          open={bulkLockDialogOpen}
          bulkCount={selectedItems.length}
          alreadyLockedCount={alreadyLockedCount}
          loading={isBulkLocking}
          onConfirm={handleBulkLockConfirm}
          onCancel={handleBulkLockCancel}
        />

        {/* Single-item Unlock Confirmation Dialog (version changed) */}
        <UnlockBaliseDialog
          open={unlockDialogOpen}
          version={baliseToUnlock?.version}
          lockedByOther={
            baliseToUnlock?.lockedBy !== permissions?.currentUserUid ? baliseToUnlock?.lockedBy : undefined
          }
          lockReason={baliseToUnlock?.lockReason}
          loading={isLocking}
          onConfirm={handleUnlockConfirm}
          onCancel={handleUnlockCancel}
        />

        {/* Bulk Unlock Confirmation Dialog */}
        <UnlockBaliseDialog
          open={bulkUnlockDialogOpen}
          bulkCount={selectedItems.length}
          loading={isBulkUnlocking}
          onConfirm={handleBulkUnlockConfirm}
          onCancel={handleBulkUnlockCancel}
        />
      </Box>
    </BalisePermissionGuard>
  );
};

export default BaliseListPage;
