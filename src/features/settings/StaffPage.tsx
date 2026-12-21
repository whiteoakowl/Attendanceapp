import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { Copy, MailPlus, MoreHorizontal, UserMinus, UserX, UserCheck, Link2Off } from 'lucide-react'
import { useAuth } from '@/app/auth'
import { useCurrentOrg } from '@/app/org'
import {
  Alert, Badge, Button, EmptyState, Field, IconButton, Input, Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger,
  Modal, PageHeader, Panel, PanelHeader, Select, Spinner, Table, TBody, Td, Th, THead, Tr, toast,
} from '@/design-system'
import { supabase, type Enums } from '@/lib/supabase'
import { callApi } from '@/lib/api'
import { errorMessage } from '@/lib/errors'
import { formatDate, ROLE_DESCRIPTIONS, ROLE_LABELS } from '@/lib/format'

type Role = Enums<'org_role'>
interface StaffRow { id: string; user_id: string; role: Role; status: Enums<'member_status'>; created_at: string; full_name: string; email: string }

function useStaff(orgId: string) {
  return useQuery({
    queryKey: ['staff', orgId],
    queryFn: async (): Promise<StaffRow[]> => {
      const { data: members, error } = await supabase.from('organization_members')
        .select('id, user_id, role, status, created_at').eq('organization_id', orgId).order('created_at')
      if (error) throw error
      const { data: profiles, error: pErr } = await supabase.from('user_profiles').select('id, full_name, email').in('id', members.map((m) => m.user_id))
      if (pErr) throw pErr
      const byId = new Map(profiles.map((p) => [p.id, p]))
      return members.map((m) => ({ ...m, full_name: byId.get(m.user_id)?.full_name ?? '', email: byId.get(m.user_id)?.email ?? '' }))
    },
  })
}

function useInvites(orgId: string) {
  return useQuery({
    queryKey: ['invites', orgId],
    queryFn: async () => {
      const { data, error } = await supabase.from('organization_invites')
        .select('id, email, role, created_at, expires_at').eq('organization_id', orgId)
        .is('accepted_at', null).is('revoked_at', null).gt('expires_at', new Date().toISOString()).order('created_at', { ascending: false })
      if (error) throw error
      return data
    },
  })
}

export function StaffPage() {
  const me = useCurrentOrg()
  const { session } = useAuth()
  const orgId = me.organization.id
  const qc = useQueryClient()
  const staff = useStaff(orgId)
  const invites = useInvites(orgId)
  const [inviteOpen, setInviteOpen] = useState(false)
  const [confirmRemove, setConfirmRemove] = useState<StaffRow | null>(null)
  const isOwner = me.role === 'owner'

  const update = useMutation({
    mutationFn: async (v: { id: string; role: Role; status: Enums<'member_status'> }) => {
      const { error } = await supabase.rpc('update_member', { member: v.id, new_role: v.role, new_status: v.status })
      if (error) throw error
    },
    onSuccess: () => { toast.success('Member updated'); return qc.invalidateQueries({ queryKey: ['staff', orgId] }) },
    onError: (e) => toast.error(errorMessage(e)),
  })
  const remove = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.rpc('remove_member', { member: id })
      if (error) throw error
    },
    onSuccess: () => { setConfirmRemove(null); toast.success('Member removed'); return qc.invalidateQueries({ queryKey: ['staff', orgId] }) },
    onError: (e) => toast.error(errorMessage(e)),
  })
  const revoke = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.rpc('revoke_invite', { invite: id })
      if (error) throw error
    },
    onSuccess: () => { toast.success('Invitation revoked'); return qc.invalidateQueries({ queryKey: ['invites', orgId] }) },
    onError: (e) => toast.error(errorMessage(e)),
  })

  const roleOptions: Role[] = isOwner ? ['owner', 'admin', 'staff', 'viewer'] : ['admin', 'staff', 'viewer']
  const canManage = (row: StaffRow) => row.user_id !== session?.user.id && (isOwner || row.role !== 'owner')

  return (
    <>
      <PageHeader
        title="Staff & permissions"
        description="People who can sign in to this organization and what they can do."
        actions={<Button variant="primary" icon={<MailPlus className="size-4" />} onClick={() => setInviteOpen(true)}>Invite staff</Button>}
      />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="flex flex-col gap-4">
          <Panel>
            <PanelHeader title="Members" description={staff.data ? `${staff.data.length} ${staff.data.length === 1 ? 'person' : 'people'}` : undefined} />
            {staff.isLoading ? <div className="flex justify-center p-8"><Spinner /></div> : staff.error ? <Alert tone="danger" className="m-4">{errorMessage(staff.error)}</Alert> : (
              <Table>
                <THead><tr><Th>Name</Th><Th>Role</Th><Th className="hidden md:table-cell">Status</Th><Th className="hidden md:table-cell">Joined</Th><Th className="w-10" /></tr></THead>
                <TBody>
                  {staff.data!.map((row) => (
                    <Tr key={row.id}>
                      <Td>
                        <div className="flex flex-col">
                          <span className="font-medium text-ink">{row.full_name || '—'}{row.user_id === session?.user.id && <span className="ml-1.5 text-xs font-normal text-muted">(you)</span>}</span>
                          <span className="text-xs text-muted">{row.email}</span>
                        </div>
                      </Td>
                      <Td className="w-40">
                        {canManage(row) ? (
                          <Select inputSize="sm" value={row.role} disabled={update.isPending}
                            onChange={(e) => update.mutate({ id: row.id, role: e.target.value as Role, status: row.status })}>
                            {roleOptions.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
                          </Select>
                        ) : <span className="text-sm">{ROLE_LABELS[row.role]}</span>}
                      </Td>
                      <Td className="hidden md:table-cell">
                        <Badge tone={row.status === 'active' ? 'success' : 'neutral'} dot>{row.status === 'active' ? 'Active' : 'Disabled'}</Badge>
                      </Td>
                      <Td className="hidden text-muted md:table-cell">{formatDate(row.created_at)}</Td>
                      <Td>
                        {canManage(row) && (
                          <Menu>
                            <MenuTrigger asChild><IconButton label="Actions" size="sm" icon={<MoreHorizontal className="size-4" />} /></MenuTrigger>
                            <MenuContent>
                              {row.status === 'active'
                                ? <MenuItem icon={<UserX />} onSelect={() => update.mutate({ id: row.id, role: row.role, status: 'disabled' })}>Disable access</MenuItem>
                                : <MenuItem icon={<UserCheck />} onSelect={() => update.mutate({ id: row.id, role: row.role, status: 'active' })}>Enable access</MenuItem>}
                              <MenuSeparator />
                              <MenuItem danger icon={<UserMinus />} onSelect={() => setConfirmRemove(row)}>Remove from organization</MenuItem>
                            </MenuContent>
                          </Menu>
                        )}
                      </Td>
                    </Tr>
                  ))}
                </TBody>
              </Table>
            )}
          </Panel>

          <Panel>
            <PanelHeader title="Pending invitations" />
            {invites.isLoading ? <div className="flex justify-center p-6"><Spinner /></div> : !invites.data?.length ? (
              <EmptyState title="No pending invitations" description="Invite colleagues to help take attendance and manage rosters." />
            ) : (
              <Table>
                <THead><tr><Th>Email</Th><Th>Role</Th><Th className="hidden md:table-cell">Expires</Th><Th className="w-10" /></tr></THead>
                <TBody>
                  {invites.data.map((inv) => (
                    <Tr key={inv.id}>
                      <Td className="font-medium text-ink">{inv.email}</Td>
                      <Td>{ROLE_LABELS[inv.role]}</Td>
                      <Td className="hidden text-muted md:table-cell">{formatDate(inv.expires_at)}</Td>
                      <Td><IconButton label="Revoke invitation" size="sm" variant="danger-ghost" icon={<Link2Off className="size-4" />} onClick={() => revoke.mutate(inv.id)} /></Td>
                    </Tr>
                  ))}
                </TBody>
              </Table>
            )}
          </Panel>
        </div>

        <Panel className="h-fit">
          <PanelHeader title="Roles" />
          <ul className="divide-y divide-line">
            {(['owner', 'admin', 'staff', 'viewer'] as const).map((r) => (
              <li key={r} className="px-4 py-2.5">
                <p className="text-sm font-medium text-ink">{ROLE_LABELS[r]}</p>
                <p className="text-xs text-muted">{ROLE_DESCRIPTIONS[r]}</p>
              </li>
            ))}
          </ul>
        </Panel>
      </div>

      <InviteModal open={inviteOpen} onOpenChange={setInviteOpen} orgId={orgId} roleOptions={roleOptions.filter((r) => r !== 'owner')} />
      <Modal open={!!confirmRemove} onOpenChange={(o) => !o && setConfirmRemove(null)} size="sm" title="Remove member?"
        description={confirmRemove ? `${confirmRemove.full_name || confirmRemove.email} will lose access to this organization immediately.` : undefined}
        footer={<>
          <Button onClick={() => setConfirmRemove(null)}>Cancel</Button>
          <Button variant="danger" loading={remove.isPending} onClick={() => confirmRemove && remove.mutate(confirmRemove.id)}>Remove</Button>
        </>}
      >{null}</Modal>
    </>
  )
}

const inviteSchema = z.object({ email: z.email('Enter a valid email'), role: z.enum(['admin', 'staff', 'viewer']) })

function InviteModal({ open, onOpenChange, orgId, roleOptions }: { open: boolean; onOpenChange: (o: boolean) => void; orgId: string; roleOptions: Role[] }) {
  const qc = useQueryClient()
  const [result, setResult] = useState<{ link: string; emailed: boolean; email: string } | null>(null)
  const { register, handleSubmit, reset, formState: { errors, isSubmitting } } = useForm({ resolver: zodResolver(inviteSchema), defaultValues: { email: '', role: 'staff' as const } })
  const close = (o: boolean) => { if (!o) { setResult(null); reset() } onOpenChange(o) }

  const onSubmit = handleSubmit(async (v) => {
    try {
      const r = await callApi<{ link: string; emailed: boolean }>('invite-staff', { organization_id: orgId, email: v.email, role: v.role })
      setResult({ ...r, email: v.email })
      await qc.invalidateQueries({ queryKey: ['invites', orgId] })
    } catch (e) { toast.error(errorMessage(e)) }
  })

  return (
    <Modal open={open} onOpenChange={close} title="Invite staff" description="They'll join this organization with the role you choose."
      footer={result ? <Button variant="primary" onClick={() => close(false)}>Done</Button> : <>
        <Button onClick={() => close(false)}>Cancel</Button>
        <Button variant="primary" loading={isSubmitting} onClick={onSubmit}>Send invitation</Button>
      </>}
    >
      {result ? (
        <div className="flex flex-col gap-3">
          <Alert tone="success" title={result.emailed ? `Invitation emailed to ${result.email}` : 'Invitation created'}>
            {result.emailed ? 'You can also share the link below directly.' : 'This person already has an account, so no email was sent. Share this link with them — it expires in 7 days.'}
          </Alert>
          <div className="flex gap-2">
            <Input readOnly value={result.link} onFocus={(e) => e.currentTarget.select()} />
            <Button icon={<Copy className="size-4" />} onClick={() => navigator.clipboard.writeText(result.link).then(() => toast.success('Link copied'))}>Copy</Button>
          </div>
        </div>
      ) : (
        <form onSubmit={onSubmit} noValidate className="grid gap-3 sm:grid-cols-[1fr_160px]">
          <Field label="Email" error={errors.email?.message}><Input type="email" autoFocus {...register('email')} /></Field>
          <Field label="Role"><Select {...register('role')}>{roleOptions.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}</Select></Field>
          <button type="submit" className="hidden" />
        </form>
      )}
    </Modal>
  )
}
