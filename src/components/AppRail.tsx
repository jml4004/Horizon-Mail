import React from "react";
import { Calendar, Mail, Settings, Users } from "lucide-react";
import type { ActiveModule } from "../types/mail";

interface AppRailProps {
  activeModule: ActiveModule;
  onSelectModule: (m: ActiveModule) => void;
  onOpenSettings: () => void;
}

export const AppRail: React.FC<AppRailProps> = ({
  activeModule,
  onSelectModule,
  onOpenSettings,
}) => {
  return (
    <nav className="app-rail" aria-label="Primary modules">
      <button
        className={`rail-btn ${activeModule === "mail" ? "active" : ""}`}
        onClick={() => onSelectModule("mail")}
        title="Mail"
      >
        <Mail size={20} />
      </button>
      <button
        className={`rail-btn ${activeModule === "calendar" ? "active" : ""}`}
        onClick={() => onSelectModule("calendar")}
        title="Calendar"
      >
        <Calendar size={20} />
      </button>
      <button
        className={`rail-btn ${activeModule === "contacts" ? "active" : ""}`}
        onClick={() => onSelectModule("contacts")}
        title="People & Contacts"
      >
        <Users size={20} />
      </button>
      <div className="rail-spacer" />
      <button
        className="rail-btn"
        onClick={onOpenSettings}
        title="Settings & Accounts"
      >
        <Settings size={19} />
      </button>
    </nav>
  );
};
