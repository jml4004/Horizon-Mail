import React from "react";
import { Calendar, Mail, Search, Users } from "lucide-react";
import type { ActiveModule } from "../types/mail";

interface MobileBottomNavProps {
  activeModule: ActiveModule;
  searchActive: boolean;
  inboxUnreadCount: number;
  onSelectModule: (m: ActiveModule) => void;
  onOpenSearch: () => void;
}

export const MobileBottomNav: React.FC<MobileBottomNavProps> = ({
  activeModule,
  searchActive,
  inboxUnreadCount,
  onSelectModule,
  onOpenSearch,
}) => {
  return (
    <nav className="mobile-bottom-nav" aria-label="Bottom navigation">
      <button
        className={`mobile-nav-tab ${
          activeModule === "mail" && !searchActive ? "active" : ""
        }`}
        onClick={() => onSelectModule("mail")}
      >
        <span className="mobile-nav-icon-wrap">
          <Mail size={21} />
          {inboxUnreadCount > 0 && (
            <span className="mobile-nav-badge">
              {inboxUnreadCount > 99 ? "99+" : inboxUnreadCount}
            </span>
          )}
        </span>
        <span>Mail</span>
      </button>

      <button
        className={`mobile-nav-tab ${
          activeModule === "calendar" ? "active" : ""
        }`}
        onClick={() => onSelectModule("calendar")}
      >
        <span className="mobile-nav-icon-wrap">
          <Calendar size={21} />
        </span>
        <span>Calendar</span>
      </button>

      <button
        className={`mobile-nav-tab ${
          activeModule === "contacts" ? "active" : ""
        }`}
        onClick={() => onSelectModule("contacts")}
      >
        <span className="mobile-nav-icon-wrap">
          <Users size={21} />
        </span>
        <span>People</span>
      </button>

      <button
        className={`mobile-nav-tab ${searchActive ? "active" : ""}`}
        onClick={onOpenSearch}
      >
        <span className="mobile-nav-icon-wrap">
          <Search size={21} />
        </span>
        <span>Search</span>
      </button>
    </nav>
  );
};
