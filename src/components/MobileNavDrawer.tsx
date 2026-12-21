import React from "react";
import {
  Archive,
  Clock,
  FileEdit,
  Folder as FolderIcon,
  FolderPlus,
  Inbox,
  Layers,
  Moon,
  Plus,
  Send,
  Settings,
  ShieldAlert,
  Star,
  Sun,
  Trash2,
  X,
} from "lucide-react";
import type { Account, Folder } from "../types/mail";
import { getInitials } from "../utils/format";
import { SNOOZED_FOLDER_ID, UNIFIED_INBOX_ID } from "./FolderSidebar";

interface MobileNavDrawerProps {
  open: boolean;
  accounts: Account[];
  folders: Folder[];
  activeAccount?: Account;
  selectedFolderId: string;
  theme: string;
  onClose: () => void;
  onSelectUnifiedInbox: () => void;
  onSelectSnoozed: () => void;
  onSelectAccount: (account: Account) => void;
  onSelectFolder: (folder: Folder) => void;
  onRequestCreateFolder: (accountId: string) => void;
  onOpenAddAccount: () => void;
  onOpenSettings: () => void;
  onToggleTheme: () => void;
}

function renderFolderIcon(role: string) {
  switch (role) {
    case "inbox":
      return <Inbox size={18} />;
    case "sent":
      return <Send size={18} />;
    case "drafts":
      return <FileEdit size={18} />;
    case "archive":
      return <Archive size={18} />;
    case "junk":
      return <ShieldAlert size={18} />;
    case "trash":
      return <Trash2 size={18} />;
    default:
      return <FolderIcon size={18} />;
  }
}

export const MobileNavDrawer: React.FC<MobileNavDrawerProps> = ({
  open,
  accounts,
  folders,
  activeAccount,
  selectedFolderId,
  theme,
  onClose,
  onSelectUnifiedInbox,
  onSelectSnoozed,
  onSelectAccount,
  onSelectFolder,
  onRequestCreateFolder,
  onOpenAddAccount,
  onOpenSettings,
  onToggleTheme,
}) => {
  if (!open) return null;

  const isUnified = selectedFolderId === UNIFIED_INBOX_ID;
  const currentAcc = activeAccount || accounts[0];
  const accountFolders = currentAcc
    ? folders.filter((f) => f.accountId === currentAcc.id)
    : [];
  const favoriteFolders = accountFolders.filter((f) =>
    ["inbox", "sent", "drafts"].includes(f.role)
  );
  const totalInboxUnread = folders
    .filter((f) => f.role === "inbox")
    .reduce((sum, f) => sum + f.unreadCount, 0);

  return (
    <div className="mobile-drawer-backdrop" onClick={onClose}>
      <aside
        className="mobile-drawer"
        onClick={(e) => e.stopPropagation()}
        aria-label="Accounts and folders"
      >
        {/* Left Outlook Mobile Account Rail */}
        <div className="mobile-drawer-rail">
          <div className="mobile-drawer-rail-accounts">
            <button
              className={`mobile-rail-avatar mobile-rail-unified ${isUnified ? "active" : ""}`}
              onClick={() => {
                onSelectUnifiedInbox();
                onClose();
              }}
              title="All Accounts (Unified Inbox)"
              aria-label="All Accounts Unified Inbox"
            >
              <Layers size={19} />
            </button>
            {accounts.map((acc) => {
              const isCurrent = !isUnified && acc.id === currentAcc?.id;
              return (
                <button
                  key={acc.id}
                  className={`mobile-rail-avatar ${isCurrent ? "active" : ""}`}
                  style={{ background: acc.color || "#0F6CBD" }}
                  onClick={() => onSelectAccount(acc)}
                  title={acc.email}
                >
                  {getInitials(acc.displayName || acc.email)}
                </button>
              );
            })}
            <button
              className="mobile-rail-action"
              onClick={() => {
                onClose();
                onOpenAddAccount();
              }}
              title="Add account"
              aria-label="Add account"
            >
              <Plus size={20} />
            </button>
          </div>

          <div className="mobile-drawer-rail-footer">
            <button
              className="mobile-rail-action"
              onClick={onToggleTheme}
              title={theme === "dark" ? "Light theme" : "Dark theme"}
              aria-label="Toggle theme"
            >
              {theme === "dark" ? <Sun size={19} /> : <Moon size={19} />}
            </button>
            <button
              className="mobile-rail-action"
              onClick={() => {
                onClose();
                onOpenSettings();
              }}
              title="Settings"
              aria-label="Settings"
            >
              <Settings size={19} />
            </button>
          </div>
        </div>

        {/* Right Folder List Panel */}
        <div className="mobile-drawer-content">
          <div className="mobile-drawer-header">
            <div style={{ minWidth: 0 }}>
              <div className="mobile-drawer-account-name">
                {isUnified ? "All Accounts" : currentAcc?.displayName || "Horizon Mail"}
              </div>
              <div className="mobile-drawer-account-email">
                {isUnified
                  ? `${accounts.length} connected ${accounts.length === 1 ? "account" : "accounts"}`
                  : currentAcc?.email || ""}
              </div>
            </div>
            <button
              className="ribbon-btn"
              onClick={onClose}
              aria-label="Close drawer"
            >
              <X size={18} />
            </button>
          </div>

          <div className="mobile-drawer-scroll">
            <div className="mobile-drawer-section">
              <div className="mobile-drawer-section-label">
                <Star size={12} />
                <span>Favorites</span>
              </div>
              <button
                key="mfav-unified-inbox"
                className={`mobile-folder-item ${isUnified ? "active" : ""}`}
                onClick={() => {
                  onSelectUnifiedInbox();
                  onClose();
                }}
              >
                <Layers size={18} />
                <span className="folder-name">All Inboxes</span>
                {totalInboxUnread > 0 && (
                  <span className="folder-badge">{totalInboxUnread}</span>
                )}
              </button>
              <button
                key="mfav-snoozed"
                className={`mobile-folder-item ${
                  selectedFolderId === SNOOZED_FOLDER_ID ? "active" : ""
                }`}
                onClick={() => {
                  onSelectSnoozed();
                  onClose();
                }}
              >
                <Clock size={18} />
                <span className="folder-name">Snoozed</span>
              </button>
              {favoriteFolders.map((folder) => (
                <button
                  key={`mfav-${folder.id}`}
                  className={`mobile-folder-item ${
                    selectedFolderId === folder.id ? "active" : ""
                  }`}
                  onClick={() => {
                    onSelectFolder(folder);
                    onClose();
                  }}
                >
                  {renderFolderIcon(folder.role)}
                  <span className="folder-name">{folder.name}</span>
                  {folder.unreadCount > 0 && (
                    <span className="folder-badge">{folder.unreadCount}</span>
                  )}
                </button>
              ))}
            </div>

            <div className="mobile-drawer-section">
              <div
                className="mobile-drawer-section-label"
                style={{ justifyContent: "space-between" }}
              >
                <span>Folders</span>
                {currentAcc && (
                  <button
                    className="folder-new-btn"
                    title="New folder"
                    aria-label="New folder"
                    onClick={() => {
                      onClose();
                      onRequestCreateFolder(currentAcc.id);
                    }}
                  >
                    <FolderPlus size={15} />
                  </button>
                )}
              </div>
              {accountFolders.map((folder) => (
                <button
                  key={folder.id}
                  className={`mobile-folder-item ${
                    selectedFolderId === folder.id ? "active" : ""
                  }`}
                  onClick={() => {
                    onSelectFolder(folder);
                    onClose();
                  }}
                >
                  {renderFolderIcon(folder.role)}
                  <span className="folder-name">{folder.name}</span>
                  {folder.unreadCount > 0 && (
                    <span className="folder-badge">{folder.unreadCount}</span>
                  )}
                </button>
              ))}
            </div>
          </div>
        </div>
      </aside>
    </div>
  );
};
