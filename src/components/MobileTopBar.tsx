import React from "react";
import {
  Archive,
  ArrowLeft,
  CheckCheck,
  Filter,
  Flag,
  FolderInput,
  MailCheck,
  MailOpen,
  RefreshCw,
  Search,
  Trash2,
  X,
} from "lucide-react";
import type { Account, ActiveModule, Folder } from "../types/mail";
import { getInitials } from "../utils/format";

interface MobileTopBarProps {
  activeModule: ActiveModule;
  activeAccount?: Account;
  currentFolder?: Folder;
  isSyncing: boolean;
  searchOpen: boolean;
  searchQuery: string;
  filterOpen: boolean;
  hasActiveFilter: boolean;
  selectedCount: number;
  allSelected: boolean;
  anySelectedUnread: boolean;
  searchInputRef: React.RefObject<HTMLInputElement>;
  onOpenDrawer: () => void;
  onSync: () => void;
  onToggleFilter: () => void;
  onOpenSearch: () => void;
  onCloseSearch: () => void;
  onSearchChange: (q: string) => void;
  onClearSelection: () => void;
  onToggleSelectAll: () => void;
  onBulkArchive: () => void;
  onBulkMove: () => void;
  onBulkDelete: () => void;
  onBulkToggleRead: () => void;
  onBulkFlag: () => void;
}

export const MobileTopBar: React.FC<MobileTopBarProps> = ({
  activeModule,
  activeAccount,
  currentFolder,
  isSyncing,
  searchOpen,
  searchQuery,
  filterOpen,
  hasActiveFilter,
  selectedCount,
  allSelected,
  anySelectedUnread,
  searchInputRef,
  onOpenDrawer,
  onSync,
  onToggleFilter,
  onOpenSearch,
  onCloseSearch,
  onSearchChange,
  onClearSelection,
  onToggleSelectAll,
  onBulkArchive,
  onBulkMove,
  onBulkDelete,
  onBulkToggleRead,
  onBulkFlag,
}) => {
  const title =
    activeModule === "mail"
      ? currentFolder?.name || "Inbox"
      : activeModule === "calendar"
      ? "Calendar"
      : "People";

  // Contextual Bulk Selection Mode Header (Outlook Mobile style)
  if (activeModule === "mail" && selectedCount > 0) {
    return (
      <header className="mobile-top-bar selection-mode" role="toolbar" aria-label="Bulk mail actions">
        <button
          className="mobile-icon-btn"
          onClick={onClearSelection}
          aria-label="Cancel selection"
          title="Cancel"
        >
          <X size={21} />
        </button>

        <div className="mobile-selection-count">
          {selectedCount} selected
        </div>

        <div className="mobile-top-actions">
          <button
            className={`mobile-icon-btn ${allSelected ? "active-pill" : ""}`}
            onClick={onToggleSelectAll}
            aria-label={allSelected ? "Deselect all" : "Select all"}
            title={allSelected ? "Deselect all" : "Select all"}
          >
            <CheckCheck size={19} />
          </button>
          <button
            className="mobile-icon-btn"
            onClick={onBulkToggleRead}
            aria-label={anySelectedUnread ? "Mark selected read" : "Mark selected unread"}
            title={anySelectedUnread ? "Mark read" : "Mark unread"}
          >
            {anySelectedUnread ? <MailCheck size={19} /> : <MailOpen size={19} />}
          </button>
          <button
            className="mobile-icon-btn"
            onClick={onBulkFlag}
            aria-label="Flag selected"
            title="Flag"
          >
            <Flag size={19} />
          </button>
          <button
            className="mobile-icon-btn"
            onClick={onBulkMove}
            aria-label="Move selected to folder"
            title="Move to folder"
          >
            <FolderInput size={19} />
          </button>
          <button
            className="mobile-icon-btn"
            onClick={onBulkArchive}
            aria-label="Archive selected"
            title="Archive"
          >
            <Archive size={19} />
          </button>
          <button
            className="mobile-icon-btn"
            onClick={onBulkDelete}
            aria-label="Delete selected"
            title="Delete"
          >
            <Trash2 size={19} />
          </button>
        </div>
      </header>
    );
  }

  if (searchOpen && activeModule === "mail") {
    return (
      <header className="mobile-top-bar search-mode">
        <button
          className="mobile-icon-btn"
          onClick={onCloseSearch}
          aria-label="Close search"
        >
          <ArrowLeft size={21} />
        </button>
        <input
          ref={searchInputRef}
          className="mobile-search-input"
          type="search"
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder="Search mail, people, subjects..."
          autoFocus
        />
        {searchQuery && (
          <button
            className="mobile-icon-btn"
            onClick={() => onSearchChange("")}
            aria-label="Clear search"
          >
            <X size={19} />
          </button>
        )}
      </header>
    );
  }

  return (
    <header className="mobile-top-bar">
      <button
        className="mobile-avatar-btn"
        onClick={onOpenDrawer}
        aria-label="Open folders and accounts"
        style={{ background: activeAccount?.color || "#0F6CBD" }}
      >
        {getInitials(activeAccount?.displayName || "HM")}
      </button>

      <div className="mobile-title-block" onClick={onOpenDrawer}>
        <div className="mobile-title">{title}</div>
        {activeAccount && (
          <div className="mobile-subtitle">
            {activeAccount.displayName &&
            activeAccount.displayName !== activeAccount.email
              ? `${activeAccount.displayName} · ${activeAccount.email}`
              : activeAccount.email}
          </div>
        )}
      </div>

      <div className="mobile-top-actions">
        {activeModule === "mail" && (
          <>
            <button
              className={`mobile-icon-btn ${filterOpen || hasActiveFilter ? "active-pill" : ""}`}
              onClick={onToggleFilter}
              aria-label="Filter messages"
              title="Filter"
            >
              <Filter size={19} />
            </button>
            <button
              className="mobile-icon-btn"
              onClick={onSync}
              disabled={isSyncing}
              aria-label="Sync mail"
              title="Sync"
            >
              <RefreshCw size={19} className={isSyncing ? "spin" : ""} />
            </button>
            <button
              className="mobile-icon-btn"
              onClick={onOpenSearch}
              aria-label="Search mail"
              title="Search"
            >
              <Search size={19} />
            </button>
          </>
        )}
      </div>
    </header>
  );
};
