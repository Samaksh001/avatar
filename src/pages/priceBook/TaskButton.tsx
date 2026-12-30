import React, { useState } from 'react';
import { useApp } from '../../app/store';
import { AssignTaskModal } from '../../components/tasks/AssignTaskModal';
import { Btn } from './ui';

export default function TaskButton({ title, taskType = 'Push specific Avatar product', notes, productName, label = 'Give a task' }: {
  title: string; taskType?: string; notes?: string; productName?: string; label?: string;
}) {
  const { firm } = useApp();
  const [open, setOpen] = useState(false);
  const [made, setMade] = useState(false);
  return (
    <>
      <Btn small title="Make a task for a salesman" onClick={() => setOpen(true)}>{made ? 'Task made ✓' : label}</Btn>
      {open && (
        <AssignTaskModal
          firm={firm}
          heading="Give a task"
          defaultTitle={title}
          defaultTaskType={taskType}
          targetProductName={productName}
          defaultNotes={notes}
          dueInDays={14}
          onClose={() => setOpen(false)}
          onCreated={() => { setMade(true); setOpen(false); }}
        />
      )}
    </>
  );
}
