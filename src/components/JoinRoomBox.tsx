import { useNavigate } from '@tanstack/react-router';
import { useState, type FormEvent } from 'react';
import { ArrowRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { isJoinableCode } from '@/game/friends-room';

/**
 * "Join room" on the lobby: type the 6-character code a friend sent you. It opens the invite page, which signs you in if needed,
 * joins the room and takes you to the waiting room (the same path as an invite link).
 */
export function JoinRoomBox() {
  const navigate = useNavigate();
  const [code, setCode] = useState('');
  const clean = code.toUpperCase();
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (isJoinableCode(clean)) await navigate({ to: '/invite/$code', params: { code: clean } });
  }
  return (
    <form onSubmit={submit} data-testid="join-room-box" className="flex flex-wrap items-center gap-2">
      <Input aria-label="Room code" data-testid="lobby-room-code" value={clean} onChange={(e) => setCode(e.target.value.replace(/[^A-Za-z0-9]/g, '').slice(0, 6))} placeholder="Room code" maxLength={6} autoComplete="off" className="w-36 font-mono uppercase" />
      <Button data-testid="lobby-join-room" type="submit" variant="secondary" disabled={!isJoinableCode(clean)}><ArrowRight />Join room</Button>
    </form>
  );
}
