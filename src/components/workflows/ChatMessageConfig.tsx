import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Loader2, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { ChannelPicker } from '@/components/vis/ChannelPicker';
import { isLayoutFieldType } from '@/lib/typed-filters';
import { CHAT_NAMES, type ChatNotification } from '@/lib/workflowChat';
import { catalogueApi } from '@/lib/vis/catalogueApi';

const RECORD_FIELDS = ['Submission ID', 'Form name'];
/** A password must not be offered for a message, and rich text is a heading written by the form's owner. */
const holdsValue = (type: string) => !isLayoutFieldType(type) && !['password', 'rich-text'].includes(type);

interface ChatMessageConfigProps {
  config: ChatNotification;
  formFields: Array<{ id: string; label: string; type: string }>;
  onChange: (config: ChatNotification) => void;
}

function InsertField({ labels, onInsert }: { labels: string[]; onInsert: (label: string) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs"><Plus className="mr-1 size-3.5" /> Insert field</Button>
      </PopoverTrigger>
      <PopoverContent className="w-64 p-0" align="end">
        <Command>
          <CommandInput placeholder="Search fields" />
          <CommandList>
            <CommandEmpty>No field found.</CommandEmpty>
            <CommandGroup>
              {labels.map((label) => (
                <CommandItem key={label} value={label} onSelect={() => { onInsert(label); setOpen(false); }}>{label}</CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

/** Settings of a workflow step that posts in a Slack or Microsoft Teams channel. */
export function ChatMessageConfig({ config, formFields, onChange }: ChatMessageConfigProps) {
  const messageBox = useRef<HTMLTextAreaElement>(null);
  const toolName = CHAT_NAMES[config.type];
  const { data, error, isLoading } = useQuery({
    queryKey: ['vis-catalogue-connections'], queryFn: catalogueApi.connections, retry: 1, staleTime: 0, refetchOnWindowFocus: 'always',
  });
  const connections = (data || []).filter((connection) => connection.config?.tool === config.type);
  const chosen = connections.find((connection) => connection.id === config.connectionId);
  const labels = [...new Set([...formFields.filter((field) => holdsValue(field.type)).map((field) => field.label.trim()).filter(Boolean), ...RECORD_FIELDS])];
  const update = (change: Partial<ChatNotification>) => onChange({ ...config, ...change });

  function insert(label: string) {
    const text = config.message || '';
    const at = messageBox.current?.selectionStart ?? text.length;
    update({ message: `${text.slice(0, at)}{{${label}}}${text.slice(at)}` });
  }

  if (isLoading) return <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Loading connections</p>;
  if (error) return <p role="alert" className="text-sm text-destructive">The connections could not be loaded. {error.message}</p>;

  const catalogueLink = (text: string) => (
    <Link to={`/vis/catalogue?tool=${config.type}`} target="_blank" className="text-primary underline-offset-2 hover:underline">{text}</Link>
  );
  if (!connections.length) {
    return (
      <div className="rounded-md border border-dashed border-border p-3 text-sm">
        <p>{toolName} is not connected yet.</p>
        <p className="mt-1 text-muted-foreground">{catalogueLink(`Connect ${toolName} in the catalogue`)}, then come back here. You can use sample data if you have no account.</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <Label htmlFor="chat-connection">{config.type === 'teams' ? 'Channel' : 'Connection'}</Label>
        <Select
          value={chosen?.id || ''}
          onValueChange={(connectionId) => update({
            connectionId, connectionName: connections.find((connection) => connection.id === connectionId)?.name, channelId: undefined, channelName: undefined,
          })}
        >
          <SelectTrigger id="chat-connection"><SelectValue placeholder="Choose a connection" /></SelectTrigger>
          <SelectContent className="bg-background z-50">
            {connections.map((connection) => <SelectItem key={connection.id} value={connection.id}>{connection.name}</SelectItem>)}
          </SelectContent>
        </Select>
        {config.connectionId && !chosen && <p className="text-xs text-destructive">The connection this step used was deleted. Choose another one.</p>}
        {chosen?.config?.sample && <p className="text-xs text-muted-foreground">Sample connection: the run shows the message, and nothing is sent.</p>}
        {config.type === 'teams' && <p className="text-xs text-muted-foreground">Each Teams channel is its own connection. {catalogueLink('Connect another channel')}</p>}
      </div>

      {config.type === 'slack' && chosen && (
        <ChannelPicker
          key={chosen.id}
          connectionId={chosen.id}
          value={config.channelId}
          valueName={config.channelName}
          onChange={({ id, name }) => update({ channelId: id, channelName: name })}
        />
      )}

      <div className="space-y-1.5">
        <Label htmlFor="chat-title">Title (optional)</Label>
        <Input id="chat-title" value={config.subject || ''} onChange={(event) => update({ subject: event.target.value })} placeholder="New incident {{Submission ID}}" />
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <Label htmlFor="chat-message">Message</Label>
          <InsertField labels={labels} onInsert={insert} />
        </div>
        <Textarea ref={messageBox} id="chat-message" rows={5} value={config.message || ''} onChange={(event) => update({ message: event.target.value })} placeholder="What people should know" />
        <p className="text-xs text-muted-foreground">A field in {'{{ }}'} is replaced by its value in the record that started this workflow.</p>
      </div>

      <div className="flex items-start gap-2">
        <Checkbox id="chat-link" checked={config.includeLink !== false} onCheckedChange={(checked) => update({ includeLink: checked === true })} />
        <div>
          <Label htmlFor="chat-link">Add a link to the record</Label>
          <p className="text-xs text-muted-foreground">People open the record in Topsqill to approve or change it.</p>
        </div>
      </div>
    </div>
  );
}
