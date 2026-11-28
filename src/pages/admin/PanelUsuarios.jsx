import GestorUsuarios from "../../components/usuarios/GestorUsuarios";
import {
  ROLES_ADMIN,
  ROLES_ADMIN_EDITABLES,
} from "../../services/usuariosService";

// El admin crea admin, editor, institución, profesor y usuario (los alumnos
// los crea cada institución) y edita también a los alumnos existentes.
export default function PanelUsuarios() {
  return (
    <GestorUsuarios
      titulo="Gestión de usuarios"
      descripcion="Administración de usuarios de Kronika"
      rolesCreables={ROLES_ADMIN}
      rolesEditables={ROLES_ADMIN_EDITABLES}
      mostrarInstitucion
    />
  );
}