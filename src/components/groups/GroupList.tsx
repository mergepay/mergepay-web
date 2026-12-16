"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Users, Plus, ArrowRight, LayoutGrid, List } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { ListSkeleton } from "@/components/ui/skeleton";
import { CreateGroupDialog } from "@/components/groups/create-group-dialog";
import { JoinGroupDialog } from "@/components/groups/join-group-dialog";
import type { Group, GroupSummary } from "@/lib/types";
import {
  getStoredGroupListPreferences,
  setStoredGroupListPreferences,
  type GroupListPreferences,
} from "@/lib/group-preferences";

export interface GroupListProps {
  /** Array of groups to render */
  groups?: (Group | GroupSummary)[];
  /** Whether groups are currently loading */
  isLoading?: boolean;
  /** Optional callback when create group button is clicked */
  onCreateGroup?: () => void;
  /** Optional callback when join group button is clicked */
  onJoinGroup?: () => void;
  /** Custom empty state message override */
  emptyMessage?: string;
  /** Custom empty state description override */
  emptyDescription?: string;
}

/**
 * Neobrutalist GroupList component.
 * Displays a grid of user groups or a helpful placeholder empty state when no groups exist.
 */
export function GroupList({
  groups = [],
  isLoading = false,
  onCreateGroup,
  onJoinGroup,
  emptyMessage = "No groups yet",
  emptyDescription = "You haven't joined any groups yet. Create a new group to get started!",
}: GroupListProps) {
  const [internalCreateOpen, setInternalCreateOpen] = useState(false);
  const [preferences, setPreferences] = useState(getStoredGroupListPreferences);
  const [internalJoinOpen, setInternalJoinOpen] = useState(false);

  const updatePreferences = (patch: Partial<GroupListPreferences>) => {
    const updated = { ...preferences, ...patch };
    setPreferences(updated);
    setStoredGroupListPreferences(updated);
  };

  const handleCreate = () => {
    if (onCreateGroup) {
      onCreateGroup();
    } else {
      setInternalCreateOpen(true);
    }
  };

  const handleJoin = () => {
    if (onJoinGroup) {
      onJoinGroup();
    } else {
      setInternalJoinOpen(true);
    }
  };

  const visibleGroups = groups
    .filter((group) => {
      if (preferences.filter === "active") return !group.archived;
      if (preferences.filter === "archived") return group.archived;
      return true;
    })
    .sort((a, b) => {
      switch (preferences.sortOrder) {
        case "oldest":
          return a.createdAt.localeCompare(b.createdAt);
        case "name-asc":
          return a.name.localeCompare(b.name);
        case "name-desc":
          return b.name.localeCompare(a.name);
        case "newest":
        default:
          return b.createdAt.localeCompare(a.createdAt);
      }
    });

  if (isLoading) {
    return (
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" data-testid="group-list-loading">
        <ListSkeleton rows={6} variant="card" />
      </div>
    );
  }

  if (groups.length === 0) {
    return (
      <>
        <div data-testid="group-list-empty">
          <EmptyState
            icon={<Users className="h-8 w-8 text-ink" />}
            title={emptyMessage}
            description={emptyDescription}
            action={
              <div className="flex flex-wrap items-center justify-center gap-2">
                <Button onClick={handleCreate} data-testid="empty-create-group-btn">
                  <Plus className="h-4 w-4 mr-1" /> Create group
                </Button>
                <Button variant="outline" onClick={handleJoin} data-testid="empty-join-group-btn">
                  <Users className="h-4 w-4 mr-1" /> Join group
                </Button>
              </div>
            }
          />
        </div>
        {!onCreateGroup && internalCreateOpen && (
          <CreateGroupDialog
            open={internalCreateOpen}
            onClose={() => setInternalCreateOpen(false)}
          />
        )}
        {!onJoinGroup && internalJoinOpen && (
          <JoinGroupDialog
            open={internalJoinOpen}
            onClose={() => setInternalJoinOpen(false)}
          />
        )}
      </>
    );
  }

  return (
    <div className="space-y-4" data-testid="group-list">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="group" aria-label="Filter groups" className="flex flex-wrap gap-1">
          {(["all", "active", "archived"] as const).map((filter) => (
            <Button
              key={filter}
              type="button"
              size="sm"
              variant={preferences.filter === filter ? "primary" : "outline"}
              aria-pressed={preferences.filter === filter}
              onClick={() => updatePreferences({ filter })}
            >
              {filter === "all" ? "All" : filter === "active" ? "Active" : "Archived"}
            </Button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <label htmlFor="group-sort" className="text-xs font-bold uppercase text-ink/60">Sort</label>
          <select
            id="group-sort"
            aria-label="Sort groups"
            value={preferences.sortOrder}
            onChange={(event) => updatePreferences({ sortOrder: event.target.value as GroupListPreferences["sortOrder"] })}
            className="min-h-[44px] rounded-lg border-2 border-ink bg-paper px-3 text-sm font-bold text-ink focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-grape/40"
          >
            <option value="newest">Newest</option>
            <option value="oldest">Oldest</option>
            <option value="name-asc">Name A to Z</option>
            <option value="name-desc">Name Z to A</option>
          </select>
          <div role="group" aria-label="Group layout" className="flex">
            <Button
              type="button"
              size="icon"
              variant={preferences.view === "grid" ? "primary" : "outline"}
              aria-label="Grid view"
              aria-pressed={preferences.view === "grid"}
              title="Grid view"
              onClick={() => updatePreferences({ view: "grid" })}
            >
              <LayoutGrid className="h-4 w-4" aria-hidden="true" />
            </Button>
            <Button
              type="button"
              size="icon"
              variant={preferences.view === "list" ? "primary" : "outline"}
              aria-label="List view"
              aria-pressed={preferences.view === "list"}
              title="List view"
              onClick={() => updatePreferences({ view: "list" })}
            >
              <List className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
        </div>
      </div>
      {visibleGroups.length === 0 ? (
        <p role="status" className="py-8 text-center text-sm text-ink/60">
          No {preferences.filter} groups.
        </p>
      ) : (
        <div
          data-testid="group-list-grid"
          className={preferences.view === "grid" ? "grid gap-4 sm:grid-cols-2 lg:grid-cols-3" : "space-y-2"}
        >
          {visibleGroups.map((group) => (
            <Link key={group.id} href={`/groups/${group.id}`} className="block h-full">
              <Card className={`h-full border-3 border-ink bg-paper ${preferences.view === "grid" ? "transition-all hover:-translate-y-1 hover:shadow-brutal-lg" : "transition-colors hover:bg-cream"}`}>
                <CardContent className={preferences.view === "grid" ? "flex h-full flex-col justify-between p-5" : "flex items-center justify-between gap-4 p-3"}>
                  <div className={preferences.view === "grid" ? "" : "flex min-w-0 items-center gap-3"}>
                    <div className="mb-3 flex items-center justify-between">
                      <span className="flex h-10 w-10 items-center justify-center rounded-xl border-3 border-ink bg-aqua shadow-brutal-sm">
                        <Users className="h-5 w-5 text-ink" aria-hidden="true" />
                      </span>
                      <span className="font-mono text-xs text-ink/50">
                        {"memberCount" in group && typeof group.memberCount === "number"
                          ? `${group.memberCount} member${group.memberCount === 1 ? "" : "s"}`
                          : "1 member"}
                      </span>
                    </div>
                    <div className="min-w-0">
                      <h3 className="truncate font-display text-lg uppercase tracking-tight text-ink">
                        {group.name}
                      </h3>
                      {group.description && (
                        <p className="mt-1 line-clamp-2 text-sm text-ink/70">
                          {group.description}
                        </p>
                      )}
                    </div>
                  </div>
                  <div className={`flex items-center justify-between text-xs font-bold uppercase text-ink ${preferences.view === "grid" ? "mt-4 border-t-2 border-ink/10 pt-3" : "shrink-0 gap-3"}`}>
                    <span>Open circle</span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </div>
                </CardContent>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
