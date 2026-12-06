// Setup type definitions for built-in Supabase Runtime APIs
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { withSupabase } from "jsr:@supabase/server@^1";

interface CrearPersonalPayload {
  email: string;
  password: string;
  codigo: string;
  nombre: string;
  apellido: string;
  ci?: string | null;
  sexo: string;
  telefono?: string | null;
  tipo_personal: string;
  estado?: string;
  especialidad_id?: string | null;
}

const tiposPermitidos = ["medico", "enfermero", "pasante"];
const sexosPermitidos = ["masculino", "femenino", "otro"];
const estadosPermitidos = ["activo", "inactivo", "suspendido"];

export default {
  fetch: withSupabase(
    { auth: "user" },

    async (req, ctx) => {
      if (req.method !== "POST") {
        return Response.json(
          { error: "Método no permitido." },
          { status: 405 },
        );
      }

      // Verificar que quien llama sea Administrador.
      const { data: esAdmin, error: errorPermiso } =
        await ctx.supabase.rpc("es_administrador");

      if (errorPermiso) {
        return Response.json(
          { error: "No se pudo verificar el perfil del usuario." },
          { status: 500 },
        );
      }

      if (esAdmin !== true) {
        return Response.json(
          { error: "No tienes permisos para crear personal." },
          { status: 403 },
        );
      }

      let datos: CrearPersonalPayload;

      try {
        datos = await req.json();
      } catch {
        return Response.json(
          { error: "Los datos enviados no son válidos." },
          { status: 400 },
        );
      }

      const email = datos.email?.trim().toLowerCase();
      const password = datos.password ?? "";
      const codigo = datos.codigo?.trim();
      const nombre = datos.nombre?.trim();
      const apellido = datos.apellido?.trim();
      const estado = datos.estado ?? "activo";

      if (!email || !email.includes("@")) {
        return Response.json(
          { error: "El correo electrónico no es válido." },
          { status: 400 },
        );
      }

      if (password.length < 10) {
        return Response.json(
          { error: "La contraseña debe tener al menos 10 caracteres." },
          { status: 400 },
        );
      }

      if (!codigo || codigo.length < 2 || codigo.length > 30) {
        return Response.json(
          { error: "El código debe tener entre 2 y 30 caracteres." },
          { status: 400 },
        );
      }

      if (!nombre || nombre.length < 2 || nombre.length > 80) {
        return Response.json(
          { error: "El nombre debe tener entre 2 y 80 caracteres." },
          { status: 400 },
        );
      }

      if (!apellido || apellido.length < 2 || apellido.length > 80) {
        return Response.json(
          { error: "El apellido debe tener entre 2 y 80 caracteres." },
          { status: 400 },
        );
      }

      if (!sexosPermitidos.includes(datos.sexo)) {
        return Response.json(
          { error: "El sexo seleccionado no es válido." },
          { status: 400 },
        );
      }

      if (!tiposPermitidos.includes(datos.tipo_personal)) {
        return Response.json(
          { error: "El tipo de personal no es válido." },
          { status: 400 },
        );
      }

      if (!estadosPermitidos.includes(estado)) {
        return Response.json(
          { error: "El estado seleccionado no es válido." },
          { status: 400 },
        );
      }

      let usuarioCreadoId: string | null = null;

      try {
        // Crear cuenta en Supabase Auth.
        const { data: authData, error: authError } =
          await ctx.supabaseAdmin.auth.admin.createUser({
            email,
            password,
            email_confirm: true,
          });

        if (authError || !authData.user) {
          const mensaje = authError?.message?.toLowerCase() ?? "";

          if (
            mensaje.includes("already") ||
            mensaje.includes("registered") ||
            mensaje.includes("exists")
          ) {
            return Response.json(
              { error: "Ya existe una cuenta registrada con ese correo." },
              { status: 409 },
            );
          }

          return Response.json(
            { error: "No se pudo crear la cuenta de acceso." },
            { status: 400 },
          );
        }

        usuarioCreadoId = authData.user.id;

        // Crear registro funcional usando la sesión del Administrador.
        // Esto mantiene RLS, auditoría y created_by asociados al Admin.
        const { data: personal, error: personalError } =
          await ctx.supabase
            .from("personal")
            .insert({
              codigo,
              nombre,
              apellido,
              ci: datos.ci?.trim() || null,
              sexo: datos.sexo,
              telefono: datos.telefono?.trim() || null,
              tipo_personal: datos.tipo_personal,
              estado,
              especialidad_id: datos.especialidad_id || null,
              user_id: usuarioCreadoId,
            })
            .select(`
              id,
              codigo,
              nombre,
              apellido,
              ci,
              sexo,
              telefono,
              tipo_personal,
              estado,
              especialidad_id
            `)
            .single();

        if (personalError) {
          // Evitar dejar una cuenta Auth huérfana.
          await ctx.supabaseAdmin.auth.admin.deleteUser(usuarioCreadoId);

          if (personalError.code === "23505") {
            return Response.json(
              {
                error:
                  "Ya existe un personal con el mismo código o CI.",
              },
              { status: 409 },
            );
          }

          return Response.json(
            { error: "No se pudo registrar el personal." },
            { status: 400 },
          );
        }

        return Response.json(
          {
            mensaje: "Personal creado correctamente.",
            personal,
          },
          { status: 201 },
        );
      } catch {
        if (usuarioCreadoId != null) {
          await ctx.supabaseAdmin.auth.admin.deleteUser(usuarioCreadoId);
        }

        return Response.json(
          { error: "Ocurrió un error al crear el personal." },
          { status: 500 },
        );
      }
    },
  ),
};