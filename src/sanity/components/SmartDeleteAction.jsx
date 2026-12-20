'use client';

import {useEffect, useMemo, useState} from 'react';
import {TrashIcon} from '@sanity/icons';
import {Button, Card, Checkbox, Dialog, Flex, Label, Spinner, Stack, Text, useToast} from '@sanity/ui';
import {useClient} from 'sanity';
import {getLocaleDefinition} from '../../i18n/config';
import {executeDeletion, inspectDeletion, publishedId, SMART_DELETE_API_VERSION} from '../smartDelete.mjs';

function DocumentList({heading, documents, critical = false}) {
  if (!documents.length) return null;
  return (
    <Stack space={3}>
      <Label>{heading} ({documents.length})</Label>
      {documents.map((document, index) => (
        <Card key={`${document.id || document.label}-${index}`} border padding={3} radius={2} tone={critical ? 'critical' : 'default'}>
          <Stack space={2}>
            <Text size={1} weight="medium">{document.label}</Text>
            <Text size={1} muted>{[document.type, document.language, document.id].filter(Boolean).join(' · ')}</Text>
            {document.reason && <Text size={1}>{document.reason}</Text>}
          </Stack>
        </Card>
      ))}
    </Stack>
  );
}

function SmartDeleteDialog({id, schemaType, onClose}) {
  const studioClient = useClient({apiVersion: SMART_DELETE_API_VERSION});
  const client = useMemo(() => studioClient.withConfig({perspective: 'raw', useCdn: false}), [studioClient]);
  const toast = useToast();
  const [selected, setSelected] = useState([publishedId(id)]);
  const [plan, setPlan] = useState(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    let active = true;
    inspectDeletion(client, id, schemaType, selected).then(nextPlan => {
      if (active) {
        setPlan(nextPlan);
        setLoading(false);
      }
    }).catch(err => {
      if (active) {
        setError(err.message);
        setLoading(false);
      }
    });
    return () => { active = false; };
  }, [client, id, schemaType, selected, refresh]);

  function toggle(memberId) {
    setLoading(true);
    setError('');
    setNotice('');
    setSelected(current => current.includes(memberId) ? current.filter(value => value !== memberId) : [...current, memberId]);
  }

  function reload() {
    setLoading(true);
    setError('');
    setRefresh(value => value + 1);
  }

  async function confirm() {
    setSubmitting(true);
    setError('');
    setNotice('');
    try {
      const latest = await inspectDeletion(client, id, schemaType, selected);
      if (JSON.stringify(latest) !== JSON.stringify(plan)) {
        setPlan(latest);
        setNotice('El contenido o sus referencias cambiaron. Revisa el impacto actualizado y vuelve a confirmar.');
        return;
      }
      await executeDeletion(client, latest);
      toast.push({status: 'success', title: 'Contenido eliminado', description: 'Se han actualizado las referencias relacionadas.'});
      onClose();
    } catch (err) {
      setPlan(null);
      setError(`No se pudo completar la eliminación. ${err.message}`);
    } finally {
      setSubmitting(false);
    }
  }

  const canDelete = plan && selected.length > 0 && plan.blockers.length === 0 && !error && !loading && !submitting;

  return (
    <Dialog
      header="Eliminación inteligente"
      id="smart-delete-document"
      width={1}
      onClose={submitting ? undefined : onClose}
      footer={(
        <Flex padding={3} gap={2} justify="flex-end">
          <Button text="Cancelar" mode="ghost" onClick={onClose} disabled={submitting} />
          {error && <Button text="Actualizar impacto" mode="ghost" onClick={reload} disabled={loading || submitting} />}
          <Button text={submitting ? 'Eliminando…' : 'Eliminar contenido'} tone="critical" disabled={!canDelete} onClick={confirm} />
        </Flex>
      )}
    >
      <Stack padding={4} space={4} style={{maxHeight: '60vh', overflowY: 'auto'}}>
        <Text size={1}>Selecciona el contenido que deseas eliminar definitivamente. Revisa las referencias que se actualizarán antes de confirmar.</Text>
        {plan?.options.map(option => (
          <Card key={option.id} border radius={2} padding={3}>
            <Flex as="label" align="center" gap={3}>
              <Checkbox checked={selected.includes(option.id)} disabled={submitting} onChange={() => toggle(option.id)} />
              <Stack space={2}>
                <Text size={1} weight="medium">{option.label}</Text>
                {option.language && <Text size={1} muted>{getLocaleDefinition(option.language).title}</Text>}
              </Stack>
            </Flex>
          </Card>
        ))}
        {loading && <Flex align="center" gap={3}><Spinner /><Text size={1}>Consultando referencias…</Text></Flex>}
        {notice && <Card tone="caution" padding={3} radius={2}><Text size={1}>{notice}</Text></Card>}
        {error && <Card tone="critical" padding={3} radius={2}><Text size={1}>{error}</Text></Card>}
        {!loading && !error && plan && selected.length > 0 && (
          <Stack space={4}>
            <DocumentList heading="Dependencias pendientes" documents={plan.blockers} critical />
            <DocumentList heading="Documentos que se eliminarán" documents={plan.deletions} />
            <DocumentList heading="Documentos que se actualizarán" documents={plan.changes} />
          </Stack>
        )}
      </Stack>
    </Dialog>
  );
}

export function SmartDeleteAction({id, type, published, draft, onComplete}) {
  const [open, setOpen] = useState(false);

  function close() {
    setOpen(false);
    onComplete?.();
  }

  return {
    label: 'Eliminación inteligente',
    icon: TrashIcon,
    tone: 'critical',
    disabled: !published && !draft,
    onHandle: () => setOpen(true),
    dialog: open ? {
      type: 'custom',
      component: <SmartDeleteDialog id={id} schemaType={type} onClose={close} />,
    } : false,
  };
}

SmartDeleteAction.action = 'delete';
