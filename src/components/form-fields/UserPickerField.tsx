import { useEffect, useMemo, useState } from 'react';
import { FormField } from '@/types/form';
import { Button } from '@/components/ui/button';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Check, ChevronDown, X, Users } from 'lucide-react';
import { useProject } from '@/contexts/ProjectContext';
import { useProjectMembership } from '@/hooks/useProjectMembership';
import { useRoles } from '@/hooks/useRoles';
import { cn } from '@/lib/utils';
import { backend as supabase } from '@/services/api';

interface UserPickerFieldProps {
  field: FormField;
  value: string | string[];
  onChange: (value: string | string[]) => void;
  error?: string;
  disabled?: boolean;
}

interface PickerUser {
  user_id: string;
  email: string;
  first_name?: string;
  last_name?: string;
  role?: string;
}

export function UserPickerField({ field, value, onChange, error, disabled }: UserPickerFieldProps) {
  const [open, setOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [resolvedUsers, setResolvedUsers] = useState<PickerUser[]>([]);
  const [allowedUserProfiles, setAllowedUserProfiles] = useState<PickerUser[]>([]);
  const [allowedUsersLoading, setAllowedUsersLoading] = useState(false);
  const { currentProject } = useProject();
  const { projectMembers, loading } = useProjectMembership(currentProject?.id || '');
  const { roles } = useRoles();

  const config = field.customConfig || {};
  const isMultiple = Boolean(config.allowMultiple || (config.maxSelections || 1) > 1);
  const maxSelections = config.maxSelections || (isMultiple ? 100 : 1);

  const selectedUserIds = useMemo(() => {
    if (!value) return [];
    return (Array.isArray(value) ? value : [value]).filter(Boolean);
  }, [value]);

  const allowedUserIds = (config as { allowedUsers?: string[] }).allowedUsers;
  const allowedUserKey = allowedUserIds ? allowedUserIds.join(',') : '';

  useEffect(() => {
    const memberIds = new Set((projectMembers || []).map((user) => user.user_id));
    const missingIds = selectedUserIds.filter((id) => !memberIds.has(id));
    if (missingIds.length === 0) {
      setResolvedUsers([]);
      return;
    }

    let cancelled = false;
    supabase
      .from('user_profiles')
      .select('id, email, first_name, last_name')
      .in('id', missingIds)
      .then(({ data }) => {
        if (cancelled) return;
        setResolvedUsers((data || []).map((profile: { id: string; email?: string; first_name?: string; last_name?: string }) => ({
          user_id: profile.id,
          email: profile.email || '',
          first_name: profile.first_name || '',
          last_name: profile.last_name || '',
        })));
      });

    return () => {
      cancelled = true;
    };
  }, [projectMembers, selectedUserIds]);

  useEffect(() => {
    if (!allowedUserIds || allowedUserIds.length === 0) {
      setAllowedUserProfiles([]);
      setAllowedUsersLoading(false);
      return;
    }

    let cancelled = false;
    setAllowedUsersLoading(true);
    supabase
      .from('user_profiles')
      .select('id, email, first_name, last_name')
      .in('id', allowedUserIds)
      .then(({ data }) => {
        if (cancelled) return;
        setAllowedUserProfiles((data || []).map((profile: { id: string; email?: string; first_name?: string; last_name?: string }) => ({
          user_id: profile.id,
          email: profile.email || '',
          first_name: profile.first_name || '',
          last_name: profile.last_name || '',
        })));
        setAllowedUsersLoading(false);
      }, () => {
        if (!cancelled) setAllowedUsersLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [allowedUserKey]);

  const knownUsers = useMemo(() => {
    const byId = new Map<string, PickerUser>();
    for (const user of projectMembers || []) byId.set(user.user_id, user);
    for (const user of [...allowedUserProfiles, ...resolvedUsers]) {
      if (!byId.has(user.user_id)) byId.set(user.user_id, user);
    }
    return byId;
  }, [projectMembers, allowedUserProfiles, resolvedUsers]);

  const selectedUsers = useMemo(() => {
    return selectedUserIds.map((id) => knownUsers.get(id) || {
      user_id: id,
      email: '',
      first_name: '',
      last_name: '',
    });
  }, [knownUsers, selectedUserIds]);

  const filteredUsers = useMemo(() => {
    let users: PickerUser[] = projectMembers || [];

    if (allowedUserIds) {
      users = allowedUserIds.length > 0
        ? allowedUserIds.map((id) => knownUsers.get(id)).filter((user): user is PickerUser => Boolean(user))
        : [];
    }

    if (config.roleFilter && users.length > 0) {
      users = users.filter((user) => user.role === config.roleFilter);
    }

    if (searchTerm && users.length > 0) {
      const needle = searchTerm.toLowerCase();
      users = users.filter((user) =>
        user.email.toLowerCase().includes(needle) ||
        `${user.first_name} ${user.last_name}`.toLowerCase().includes(needle)
      );
    }

    return users;
  }, [projectMembers, allowedUserKey, knownUsers, config.roleFilter, searchTerm]);

  const handleUserSelect = (userId: string) => {
    if (disabled) return;

    if (isMultiple) {
      const currentSelection = Array.isArray(value) ? value : (value ? [value] : []);
      if (currentSelection.includes(userId)) {
        onChange(currentSelection.filter((id) => id !== userId));
      } else if (currentSelection.length < maxSelections) {
        onChange([...currentSelection, userId]);
      }
      return;
    }

    onChange(userId === value ? '' : userId);
    setOpen(false);
  };

  const removeUser = (userId: string) => {
    if (disabled) return;
    if (isMultiple) {
      const currentSelection = Array.isArray(value) ? value : [];
      onChange(currentSelection.filter((id) => id !== userId));
      return;
    }
    onChange('');
  };

  const getUserDisplayName = (user: PickerUser) => {
    const name = `${user.first_name || ''} ${user.last_name || ''}`.trim();
    if (name) return name;
    if (user.email) return user.email;
    return 'Selected user';
  };

  const getUserInitials = (user: PickerUser) => {
    if (user.first_name && user.last_name) {
      return `${user.first_name[0]}${user.last_name[0]}`.toUpperCase();
    }
    if (user.email) return user.email[0].toUpperCase();
    return '?';
  };

  const triggerLabel = (() => {
    if (selectedUsers.length === 0) {
      return field.placeholder || `Select ${isMultiple ? 'users' : 'user'}...`;
    }
    if (!isMultiple) return getUserDisplayName(selectedUsers[0]);
    if (selectedUsers.length <= 2) return selectedUsers.map(getUserDisplayName).join(', ');
    return `${selectedUsers.length} users selected`;
  })();

  return (
    <div className="w-full">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="outline"
            role="combobox"
            aria-expanded={open}
            className="h-10 w-full justify-between rounded-md px-3 font-normal text-black disabled:opacity-100 disabled:text-black"
            disabled={disabled}
          >
            <span className="flex min-w-0 items-center gap-2">
              {selectedUsers.length === 0 && (
                <Users className="h-4 w-4 shrink-0 text-module-access" />
              )}
              <span className={cn('truncate', selectedUsers.length === 0 && 'text-muted-foreground')}>
                {triggerLabel}
              </span>
            </span>
            <span className="ml-2 flex shrink-0 items-center gap-1">
              {!disabled && selectedUsers.length > 0 && !isMultiple && (
                <span
                  role="button"
                  tabIndex={0}
                  aria-label="Clear selected user"
                  className="rounded-sm p-0.5 text-muted-foreground hover:text-foreground"
                  onClick={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    removeUser(selectedUsers[0].user_id);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      event.stopPropagation();
                      removeUser(selectedUsers[0].user_id);
                    }
                  }}
                >
                  <X className="h-3.5 w-3.5" />
                </span>
              )}
              <ChevronDown className="h-4 w-4 opacity-50" />
            </span>
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-[var(--radix-popover-trigger-width)] p-0" align="start">
          <Command shouldFilter={false}>
            <CommandInput
              placeholder="Search users..."
              value={searchTerm}
              onValueChange={setSearchTerm}
            />
            {isMultiple && selectedUsers.length > 0 && (
              <div className="border-b px-2 py-2">
                <p className="px-1 pb-1 text-xs font-medium text-muted-foreground">
                  Selected ({selectedUsers.length})
                </p>
                <div className="max-h-36 space-y-1 overflow-y-auto pr-1">
                  {selectedUsers.map((user) => (
                    <div key={user.user_id} className="flex items-center gap-2 rounded-md px-1 py-1">
                      <Avatar className="h-6 w-6">
                        <AvatarFallback className="text-[10px]">{getUserInitials(user)}</AvatarFallback>
                      </Avatar>
                      <span className="min-w-0 flex-1 truncate text-sm">{getUserDisplayName(user)}</span>
                      {!disabled && (
                        <button
                          type="button"
                          className="rounded-sm p-0.5 text-muted-foreground hover:text-foreground"
                          aria-label={`Remove ${getUserDisplayName(user)}`}
                          onClick={() => removeUser(user.user_id)}
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
            <CommandList className="max-h-56">
              <CommandEmpty>
                {loading || allowedUsersLoading ? 'Loading users...' : 'No users found.'}
              </CommandEmpty>
              <CommandGroup>
                {filteredUsers.map((user) => {
                  const isSelected = selectedUserIds.includes(user.user_id);
                  return (
                    <CommandItem
                      key={user.user_id}
                      value={user.user_id}
                      onSelect={() => handleUserSelect(user.user_id)}
                      className="flex items-center gap-3"
                    >
                      <Avatar className="h-8 w-8">
                        <AvatarFallback>{getUserInitials(user)}</AvatarFallback>
                      </Avatar>
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-medium">{getUserDisplayName(user)}</div>
                        <div className="truncate text-sm text-muted-foreground">{user.email}</div>
                      </div>
                      <Check className={cn('h-4 w-4', isSelected ? 'opacity-100' : 'opacity-0')} />
                    </CommandItem>
                  );
                })}
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>

      {config.assignRole && (
        <div className="mt-2 text-sm text-muted-foreground">
          Selected users will be assigned the role:{' '}
          <span className="font-medium">
            {roles.find((role) => role.id === config.assignRole)?.name || config.assignRole}
          </span>
        </div>
      )}

      {isMultiple && (
        <p className="mt-1 text-xs text-muted-foreground">
          {selectedUserIds.length} selected
          {config.maxSelections ? ` of ${config.maxSelections}` : ''}
        </p>
      )}

      {error && <p className="mt-1 text-sm text-red-500">{error}</p>}
    </div>
  );
}
