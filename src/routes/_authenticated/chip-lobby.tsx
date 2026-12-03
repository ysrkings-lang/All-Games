import {createFileRoute} from '@tanstack/react-router';
import {AccountShell} from '@/features/AccountShell';
import {pageHead} from '@/features/meta';
import {virtualWalletOptions} from '@/features/virtual-coins/wallet-query';
import {VirtualEntryLobby} from '@/components/lobby/VirtualEntryLobby';
import {CHIP_TABLES_OPEN} from '@/features/virtual-coins/flag';
export const Route=createFileRoute('/_authenticated/chip-lobby')({head:()=>pageHead('Virtual chip lobby','Optional JSK Rummy virtual-chip tables, reserved entries and non-monetary prizes.'),loader:({context})=>CHIP_TABLES_OPEN?context.queryClient.ensureQueryData(virtualWalletOptions):null,component:()=> <AccountShell title="Virtual chip lobby">{CHIP_TABLES_OPEN?<VirtualEntryLobby/>:<p data-testid="chip-closed">Chip tables are not open yet.</p>}</AccountShell>});
