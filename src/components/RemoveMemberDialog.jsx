import { removeProjectMember } from '../lib/api.js';
import { memberName } from '../lib/projects.js';
import ConfirmDialog from './ConfirmDialog.jsx';

/** Take a teammate off a project, or withdraw an invitation. Neither can be undone. onDone(text) after it worked. */
export default function RemoveMemberDialog({ project, member, onDone, onClose }) {
  const name = memberName(member);
  const invited = member.status === 'invited';
  return (
    <ConfirmDialog title={invited ? `Withdraw the invitation for ${name}?` : `Remove ${name}?`}
      confirmLabel={invited ? 'Withdraw invitation' : 'Remove from project'} busyLabel={invited ? 'Withdrawing' : 'Removing'} cancelLabel={invited ? 'Keep it' : 'Keep them'}
      onConfirm={async () => {
        await removeProjectMember(project.id, member.id);
        onDone(invited ? `The invitation for ${name} is withdrawn.` : `${name} is no longer on ${project.title}.`);
      }} onClose={onClose}>
      {invited
        ? <p>They will no longer be able to join {project.title}, and they cannot be invited to it again.</p>
        : <p>They will no longer see {project.title} or send requests on it, and they cannot be invited to it again. If they have an open request on it, that has to be finished or cancelled first.</p>}
    </ConfirmDialog>
  );
}
