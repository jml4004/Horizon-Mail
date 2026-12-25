import React from "react";
import { Mail, Moon, Search, Settings, Sun, X } from "lucide-react";
import type { Account } from "../types/mail";
import { getInitials } from "../utils/format";

interface HeaderBarProps {
  searchQuery: string;
  onSearchChange: (q: string) => void;
  searchInputRef: React.RefObject<HTMLInputElement>;
  theme: string;
  onToggleTheme: () => void;
  onOpenSettings: () => void;
  activeAccount?: Account;
}

export const HeaderBar: React.FC<HeaderBarProps> = ({
  searchQuery,
  onSearchChange,
  searchInputRef,
  theme,
  onToggleTheme,
  onOpenSettings,
  activeAccount,
}) => {
  return (
    <header className="header-bar">
      <div className="header-brand">
        <div className="brand-mark">
          <Mail size={16} />
        </div>
        <span>Horizon Mail</span>
      </div>

      <div className="header-search">
        <Search size={15} className="search-icon" />
        <input
          ref={searchInputRef}
          type="text"
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder="Search mail, people, and subjects (Ctrl+K)"
          aria-label="Search mail"
        />
        {searchQuery && (
          <button
            className="clear-search-btn"
            onClick={() => onSearchChange("")}
            title="Clear search"
          >
            <X size={14} />
          </button>
        )}
      </div>

      <div className="header-actions">
        <button
          className="header-icon-btn"
          onClick={onToggleTheme}
          title={theme === "dark" ? "Switch to Light theme" : "Switch to Dark theme"}
        >
          {theme === "dark" ? <Sun size={17} /> : <Moon size={17} />}
        </button>
        <button
          className="header-icon-btn"
          onClick={onOpenSettings}
          title="Settings & OAuth 2.0 setup"
        >
          <Settings size={17} />
        </button>
        <button
          className="header-avatar"
          onClick={onOpenSettings}
          style={
            activeAccount?.color ? { background: activeAccount.color } : undefined
          }
          title={
            activeAccount
              ? `${activeAccount.displayName} (${activeAccount.email})`
              : "Account settings"
          }
        >
          {getInitials(activeAccount?.displayName || "HM")}
        </button>
      </div>
    </header>
  );
};
