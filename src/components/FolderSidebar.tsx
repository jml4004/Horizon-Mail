import React, { useState } from "react";
import {
  Archive,
  ChevronDown,
  ChevronRight,
  Clock,
  FileEdit,
  Folder as FolderIcon,
  FolderPlus,
  Inbox,
  Layers,
  Plus,
  Send,
  ShieldAlert,
  Star,
  Trash2,
} from "lucide-react";
import type { Account, Folder } from "../types/mail";

export const UNIFIED_INBOX_ID = "unified-inbox";
export const SNOOZED_FOLDER_ID = "snoozed";

interface FolderSidebarProps {
  accounts: Account[];
  folders: Folder[];
  selectedFolderId: string;
  onSelectFolder: (folder: Folder) => void;
  onSelectUnifiedInbox: () => void;
  onSelectSnoozed: () => void;
  onRequestCreateFolder: (accountId: string) => void;
  onOpenAddAccount: () => void;
}

function renderFolderIcon(role: string) {
  switch (role) {
    case "inbox":
      return <Inbox size={15} />;
    case "sent":
      return <Send size={15} />;
    case "drafts":
      return <FileEdit size={15} />;
    case "archive":
      return <Archive size={15} />;
    case "junk":
      return <ShieldAlert size={15} />;
    case "trash":
      return <Trash2 size={15} />;
    default:
      return <FolderIcon size={15} />;
  }
}

export const FolderSidebar: React.FC<FolderSidebarProps> = ({
  accounts,
  folders,
  selectedFolderId,
  onSelectFolder,
  onSelectUnifiedInbox,
  onSelectSnoozed,
  onRequestCreateFolder,
  onOpenAddAccount,
}) => {
  const [favoritesOpen, setFavoritesOpen] = useState(true);
  const [collapsedAccounts, setCollapsedAccounts] = useState<Record<string, boolean>>({});

  const toggleAccount = (id: string) => {
    setCollapsedAccounts((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const totalInboxUnread = folders
    .filter((f) => f.role === "inbox")
    .reduce((sum, f) => sum + f.unreadCount, 0);

  // Favorites shows All Inboxes (Unified) + primary Inbox, Sent, Drafts of default/first account
  const primaryAccount = accounts[0];
  const favoriteFolders = primaryAccount
    ? folders.filter(
        (f) =>
          f.accountId === primaryAccount.id &&
          ["inbox", "sent", "drafts"].includes(f.role)
      )
    : [];

  return (
    <aside className="folder-sidebar" aria-label="Mail folders">
      <div className="folder-scroll">
        {favoriteFolders.length > 0 && (
          <div>
            <div
              className="folder-section-header"
              onClick={() => setFavoritesOpen((v) => !v)}
            >
              {favoritesOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
              <Star size={12} />
              <span>Favorites</span>
            </div>
            {favoritesOpen && (
              <>
                <button
                  key="fav-unified-inbox"
                  className={`folder-item ${
                    selectedFolderId === UNIFIED_INBOX_ID ? "active" : ""
                  }`}
                  onClick={onSelectUnifiedInbox}
                >
                  <Layers size={15} />
                  <span className="folder-name">All Inboxes</span>
                  {totalInboxUnread > 0 && (
                    <span className="folder-badge">{totalInboxUnread}</span>
                  )}
                </button>
                <button
                  key="fav-snoozed"
                  className={`folder-item ${
                    selectedFolderId === SNOOZED_FOLDER_ID ? "active" : ""
                  }`}
                  onClick={onSelectSnoozed}
                >
                  <Clock size={15} />
                  <span className="folder-name">Snoozed</span>
                </button>
                {favoriteFolders.map((folder) => (
                  <button
                    key={`fav-${folder.id}`}
                    className={`folder-item ${selectedFolderId === folder.id ? "active" : ""}`}
                    onClick={() => onSelectFolder(folder)}
                  >
                    {renderFolderIcon(folder.role)}
                    <span className="folder-name">{folder.name}</span>
                    {folder.unreadCount > 0 && (
                      <span className="folder-badge">{folder.unreadCount}</span>
                    )}
                  </button>
                ))}
              </>
            )}
          </div>
        )}

        {accounts.map((account) => {
          const isCollapsed = !!collapsedAccounts[account.id];
          const accountFolders = folders.filter((f) => f.accountId === account.id);
          return (
            <div key={account.id} style={{ marginTop: 6 }}>
              <div
                className="folder-account-header"
                onClick={() => toggleAccount(account.id)}
                title={`${account.displayName} (${account.email})`}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0, flex: 1 }}>
                  {isCollapsed ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
                  <span
                    className="account-dot"
                    style={{ background: account.color || "#0F6CBD" }}
                  />
                  <span
                    style={{
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {account.displayName || account.email}
                  </span>
                </div>
                <button
                  className="folder-new-btn"
                  title="New folder"
                  aria-label={`Create folder in ${account.email}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onRequestCreateFolder(account.id);
                  }}
                >
                  <FolderPlus size={13} />
                </button>
              </div>
              {!isCollapsed &&
                accountFolders.map((folder) => (
                  <button
                    key={folder.id}
                    className={`folder-item ${selectedFolderId === folder.id ? "active" : ""}`}
                    onClick={() => onSelectFolder(folder)}
                  >
                    {renderFolderIcon(folder.role)}
                    <span className="folder-name">{folder.name}</span>
                    {folder.unreadCount > 0 && (
                      <span className="folder-badge">{folder.unreadCount}</span>
                    )}
                  </button>
                ))}
            </div>
          );
        })}
      </div>

      <div className="sidebar-footer">
        <button className="add-account-btn" onClick={onOpenAddAccount}>
          <Plus size={15} />
          Add account
        </button>
      </div>
    </aside>
  );
};
