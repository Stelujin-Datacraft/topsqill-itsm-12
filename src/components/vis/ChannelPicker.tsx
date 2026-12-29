import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Check, ChevronsUpDown, Hash, Lock } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { Label } from '@/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { catalogueApi } from '@/lib/vis/catalogueApi';
import { cn } from '@/lib/utils';

interface ChannelPickerProps {
  connectionId: string;
  value?: string;
  /** Shown until the channels are loaded, or when the channel can no longer be seen. */
  valueName?: string;
  onChange: (channel: { id: string; name: string }) => void;
}

export function ChannelPicker({ connectionId, value, valueName, onChange }: ChannelPickerProps) {
  const [open, setOpen] = useState(false);
  const { data: channels, error, isLoading, refetch } = useQuery({
    queryKey: ['vis-channels', connectionId], queryFn: () => catalogueApi.channels(connectionId), retry: false, staleTime: 60_000,
  });
  const name = channels?.find((channel) => channel.id === value)?.name || valueName;

  return (
    <div className="space-y-1.5">
      <Label htmlFor="chat-channel">Channel</Label>
      <Popover open={open} onOpenChange={setOpen} modal>
        <PopoverTrigger asChild>
          <Button id="chat-channel" type="button" variant="outline" role="combobox" aria-expanded={open} className="w-full justify-between font-normal">
            <span className={cn('truncate', !value && 'text-muted-foreground')}>
              {value ? `#${name || value}` : isLoading ? 'Loading channels' : 'Choose a channel'}
            </span>
            <ChevronsUpDown className="ml-2 size-4 shrink-0 opacity-50" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-[--radix-popover-trigger-width] min-w-64 p-0" align="start">
          <Command>
            <CommandInput placeholder="Search channels" />
            <CommandList>
              <CommandEmpty>{isLoading ? 'Loading channels' : 'No channel found.'}</CommandEmpty>
              <CommandGroup>
                {(channels || []).map((channel) => (
                  <CommandItem key={channel.id} value={`${channel.name} ${channel.id}`} onSelect={() => { onChange(channel); setOpen(false); }}>
                    {channel.private ? <Lock className="mr-2 size-3.5" /> : <Hash className="mr-2 size-3.5" />}
                    <span className="truncate">{channel.name}</span>
                    {channel.id === value && <Check className="ml-auto size-4" />}
                  </CommandItem>
                ))}
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
      {error ? (
        <p role="alert" className="text-xs text-destructive">
          {error.message}{' '}
          <button type="button" className="underline underline-offset-2" onClick={() => void refetch()}>Try again</button>
        </p>
      ) : (
        <p className="text-xs text-muted-foreground">A private channel appears here after you invite the app to it.</p>
      )}
    </div>
  );
}
