import { useParams, useNavigate } from "react-router-dom";
import { ConfirmButton, ICONS } from "../components/ui";
import { deleteWithUndo } from "../lib/undo";
import { ProjectDetailContent } from "../components/ProjectDetailContent";
import { useProject, useDeleteProject } from "../db/hooks/useProjects";
import { useTabName } from "../hooks/useTabName";
import { useT } from "../i18n/useT";

export function ProjectDetailPage() {
  const { id } = useParams<{ id: string }>();
  const projectId = Number(id);
  const { data: project } = useProject(projectId);
  const deleteProject = useDeleteProject();
  const navigate = useNavigate();
  const t = useT();

  useTabName(project?.name);

  return (
    <ProjectDetailContent
      projectId={projectId}
      onBack={() => navigate(-1)}
      actions={
        <ConfirmButton
          label={t.delete}
          question={t.confirm_delete_project}
          icon={ICONS.delete}
          variant="danger"
          onConfirm={() => deleteWithUndo(deleteProject, projectId, t.toast_project_deleted, () => navigate("/projects"))}
        />
      }
    />
  );
}
