import { useNavigate, useParams } from "react-router-dom";
import { useMachine } from "../db/hooks/useUpkeep";
import { useTabName } from "../hooks/useTabName";
import { MachineDetail } from "../components/upkeep/MachineDetail";

export function MachinePage() {
  const navigate = useNavigate();
  const { id } = useParams();
  const machineId = id ? Number(id) : null;
  useTabName(useMachine(machineId).data?.name);

  return (
    <div>
      {machineId !== null && <MachineDetail machineId={machineId} onBack={() => navigate("/upkeep?tab=machines")} />}
    </div>
  );
}
