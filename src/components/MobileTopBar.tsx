import React from "react";
import {
  ArrowLeft,
  Filter,
  RefreshCw,
  Search,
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
  searchInputRef: React.RefObject<HTMLInputElement>;
  onOpenDrawer: () => void;
  onSync: () => void;
  onToggleFilter: () => void;
  onOpenSearch: () => void;
  onCloseSearch: () => void;
  onSearchChange: (q: string) => void;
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
  searchInputRef,
  onOpenDrawer,
  onSync,
  onToggleFilter,
  onOpenSearch,
  onCloseSearch,
  onSearchChange,
}) => {
  const title =
    activeModule === "mail"
      ? currentFolder?.name || "Inbox"
      : activeModule === "calendar"
      ? "Calendar"
      : "People";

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
          <div className="mobile-subtitle">{activeAccount.email}</div>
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
