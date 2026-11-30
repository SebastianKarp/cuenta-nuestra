# Cuenta Nuestra

App de gastos compartidos para parejas. PWA instalable en el celular, con
sincronización en tiempo real entre los dos.

Responde tres preguntas que las apps del rubro suelen mezclar: **cuánto nos
debemos**, **en qué se nos va la plata** y **cuánto le tocó a cada uno**.

**Stack:** React, TypeScript, Supabase (PostgreSQL) y Vercel · **249 tests
automatizados**, incluidas las reglas de privacidad.

> Los nombres y los montos de este repositorio son de ejemplo.

## Cómo se hizo

Es un proyecto propio de [Sebastián Karp](https://www.linkedin.com/in/sebakarp/).
Lo diseñé y lo construí **usando IA para escribir el código**: no programo en
React ni en TypeScript por mi cuenta. Mi parte fue el producto: qué problema
resolver y cómo tenía que funcionar. La app se usa de verdad, y cada función
salió de un problema encontrado usándola.

Las decisiones de diseño y los errores que las motivaron están explicados más
abajo, en [Cómo está armado](#cómo-está-armado).

---

## Probarla ahora mismo (sin configurar nada)

```bash
npm install && npm run demo
```

Abre <http://localhost:5173> con datos de ejemplo en memoria. No toca la red ni
guarda nada. Sirve para verla, mostrarla y decidir si te gusta antes de crear la
base de datos.

---

## Ponerla en funcionamiento de verdad

### 1. Crear el proyecto de Supabase

1. Entrá a <https://supabase.com> y creá un proyecto (el plan gratuito sobra:
   500 MB de base y 2 GB de tráfico al mes, contra los ~200 KB al año que ocupa
   una pareja).
2. Elegí la región más cercana. Para Argentina, `South America (São Paulo)`.
3. Guardá la contraseña de la base en algún lado. No la vas a necesitar para la
   app, pero recuperarla después es un dolor de cabeza.

### 2. Crear las tablas

En el panel de Supabase, **SQL Editor → New query**, y ejecutá en este orden:

1. Todo el contenido de [`supabase/migrations/0001_init.sql`](supabase/migrations/0001_init.sql)
2. Todo el contenido de [`supabase/migrations/0002_api.sql`](supabase/migrations/0002_api.sql)
3. Todo el contenido de [`supabase/migrations/0003_personal.sql`](supabase/migrations/0003_personal.sql)
4. Todo el contenido de [`supabase/migrations/0004_cuenta.sql`](supabase/migrations/0004_cuenta.sql)
5. Todo el contenido de [`supabase/migrations/0005_push.sql`](supabase/migrations/0005_push.sql)
6. Todo el contenido de [`supabase/migrations/0006_recordatorios.sql`](supabase/migrations/0006_recordatorios.sql)

Cada uno tiene que terminar con "Success. No rows returned".

> `0002_api.sql` se puede volver a correr entero cuando quieras: borra las
> funciones `api_*` antes de recrearlas, así que cambiar la firma de una nunca
> deja una versión vieja dando vueltas.

### 3. Conectar la app

**Project Settings → API**, y copiá dos valores:

```bash
cp .env.example .env.local
```

Editá `.env.local`:

```
VITE_SUPABASE_URL=https://xxxxxxxx.supabase.co
VITE_SUPABASE_ANON_KEY=sb_publishable_xxxxxxxx
```

La clave pública aparece como **publishable** en los proyectos nuevos
(`sb_publishable_...`) y como **anon** en los viejos (`eyJhbGciOi...`). Sirve
cualquiera de las dos.

> Es pública por diseño: viaja compilada en el JavaScript del celular. Lo que
> protege los datos es Row Level Security dentro de Postgres, no esconder esa
> clave. La clave **secreta** (`sb_secret_...` o `service_role`) nunca va en el
> navegador.

**Para verificar que quedó bien**, con el `.env.local` cargado:

```bash
node --env-file=.env.local -e "fetch(process.env.VITE_SUPABASE_URL+'/rest/v1/groups?select=id&limit=1',{headers:{apikey:process.env.VITE_SUPABASE_ANON_KEY}}).then(r=>r.text()).then(console.log)"
```

`[]` significa que todo está bien: las credenciales andan, las tablas existen y
RLS está bloqueando como corresponde (sin sesión no se ve nada). Si dice
`Could not find the table`, falta correr los SQL del paso anterior.

### 4. Arrancar

```bash
npm run dev
```

Creás tu cuenta, creás el grupo, y desde **Ajustes** generás un código de 6
letras para que entre la otra persona.

> Por defecto Supabase pide confirmar el email. Si querés saltear ese paso
> mientras probás: **Authentication → Providers → Email → Confirm email: off**.

---

## Publicarla para usarla en el celular

Una PWA necesita HTTPS, así que hay que subirla a algún lado. Con Vercel o
Netlify es gratis y son dos minutos:

```bash
npm run build
```

Subí la carpeta `dist/` (o conectá el repo). Las dos variables `VITE_*` van
cargadas como variables de entorno del proyecto. Los archivos de reescritura ya
están: [`vercel.json`](vercel.json) y [`public/_redirects`](public/_redirects).

**Instalarla en el celular:**

- **Android / Chrome**: menú ⋮ → "Instalar aplicación".
- **iPhone / Safari**: Compartir → "Agregar a pantalla de inicio". Tiene que ser
  Safari; desde Chrome en iOS no se puede.

Queda con ícono propio, sin barra de navegador, y arranca aunque no haya señal.

---

## Cómo está armado

```
src/lib/          Dominio puro, sin React ni red. Es la parte que hay que cuidar.
  money.ts        Centavos enteros, parseo de "1.234,56", formato es-AR.
  split.ts        Motor de división. Método del resto mayor, aritmética BigInt.
  balance.ts      Balance derivado del libro de movimientos y deudas mínimas.
  recurring.ts    Fechas de los gastos automáticos.
  stats.ts        Agregaciones para los gráficos.
  cash.ts         Tu cuenta: lo que entra, lo que sale y lo que queda.
  movements.ts    Gastos y pagos de saldo mezclados en una sola lista.
  push.ts         Avisos al celular: permiso, suscripción y aviso.
  categories.ts   Nombres de categoría y los 94 íconos, con su nombre en castellano.
src/store/        Estado, tiempo real, caché local y cola de salida.
src/components/   Piezas de UI, incluidos los gráficos SVG.
src/pages/        Las cuatro pantallas.
supabase/         Esquema, RLS y funciones de API.
  functions/      La Edge Function que manda los avisos (lo único fuera del navegador).
tests/            249 tests: 207 del dominio y 42 del SQL.
  helpers/pg.ts   Un Postgres de verdad (PGlite) para probar las migraciones.
```

```bash
npm test          # los 249 tests
npm run typecheck # TypeScript en modo estricto
npm run build     # bundle de producción
npm run icons     # regenerar los íconos de la PWA
```

### Cinco decisiones que conviene no deshacer

1. **La plata son enteros en centavos, nunca `float`.** `0.1 + 0.2 !== 0.3`: a
   los doscientos gastos el balance queda descuadrado y nadie sabe por qué.

2. **El porcentaje es un input, no el dato.** Cada gasto guarda los centavos
   exactos de cada uno (`expense_shares`). El 60/40 es sólo lo que se tipeó. Un
   *constraint trigger* diferido en Postgres garantiza que las partes sumen
   siempre el total del gasto: es imposible guardar un reparto que no cierre.

3. **El balance no se guarda: se calcula.** `lo que pagué − lo que me tocaba +
   lo que salí a saldar`. Un campo `balance` mutable es la fuente garantizada de
   bugs irreparables: alcanza una escritura fallida a la mitad para que quede mal
   para siempre.

4. **"Ya se pagó" agrega un movimiento, no resetea nada.** Queda el historial
   auditable de cada cierre de mes, y el saldo se puede reconstruir desde el
   primer gasto.

5. **La privacidad vive en la base.** Las policies de RLS usan
   `is_group_member()`; sin pertenecer al grupo no hay fila visible, ni siquiera
   hablándole directo a la API con la clave pública en la mano.

### Compras en cuotas

Acá casi todo se compra en 3, 6 o 12 cuotas, y eso no es lo mismo que un gasto
fijo: tiene principio y fin. En la pantalla de recurrentes hay dos modos,
**Fijo** y **🧾 En cuotas**.

Cargás el monto **de la cuota** (que es lo que dice el ticket) y la cantidad. La
app muestra el total y en qué fecha cae la última antes de que confirmes, y
después:

- Genera cada cuota con su fecha real y la numera: `Heladera (5/12)`.
- **Frena sola al llegar a la última.** Nadie tiene que acordarse de apagarla, y
  el mes trece la compra deja de sumar al balance.
- En Ajustes se ve en qué va: *"Cuota 5 de 12 · el 15 de septiembre · faltan 8"*.

El número de cuota se **cuenta** recorriendo la serie desde `starts_on`, no se
guarda en un contador. Un contador mutable se desincroniza en cuanto una
generación falla a la mitad o dos celulares corren a la vez, y después no hay
forma de saber cuál era el valor correcto. Contar son decenas de pasos y siempre
da lo mismo — el mismo criterio que con el balance.

> Cambiar la cantidad de cuotas después de creada la regla está bloqueado a
> propósito: renumeraría las cuotas ya anotadas y quedarían dos gastos distintos
> diciendo ser la 3/6.

### Quién pagó vs. quién anotó, y el aviso de duplicados

Son dos datos distintos y la app los guarda por separado: `paid_by` (quien puso
la plata, que es lo que mueve el balance) y `created_by` (quien lo cargó, que
queda en el historial). Por eso funciona la escena típica: uno paga en la caja y
el otro lo anota mientras tanto. El selector **"Lo pagó"** viene con *Yo* marcado
—el caso normal— y cambiarlo es un toque.

Esa costumbre trae un riesgo propio: **que los dos anoten el mismo gasto.** Y el
error va para el lado peor — si te olvidás de anotar, perdés vos; si se anota dos
veces, el otro cobra de más, que es lo que se descubre discutiendo a fin de mes.

Al guardar, si ya hay un movimiento del mismo monto con hasta un día de
diferencia, la app pregunta antes de confirmar y muestra cuál es, quién lo pagó y
quién lo anotó. Dos salidas: **"Es otro, guardalo igual"** o **"Ya estaba, no lo
anoto"**. No bloquea nada, solo pregunta una vez.

Dos decisiones del criterio de comparación (`findPossibleDuplicates` en
[`src/lib/stats.ts`](src/lib/stats.ts)):

- **La descripción no se compara.** El punto es justamente que cada uno lo
  escribe distinto —"cena" y "cena afuera"—; exigir que coincida haría que el
  aviso no salte nunca.
- **La ventana es de un día**, no del día exacto, porque el que anota tarde deja
  la fecha de hoy sin darse cuenta de que el gasto fue ayer.

Un préstamo y un gasto del mismo monto nunca se confunden entre sí.

### Los pagos de saldo están en la lista

Un pago de saldo mueve lo que se deben igual que un gasto, así que va en la
misma lista de movimientos, en Inicio y en Gastos:

```
LUNES, 27 DE OCTUBRE
🤝  Ana te pagó                     $ 150.000
    Transferencia · saldo                te saldó
```

Durante dos meses solo se vieron en Ajustes, y eso rompía la lectura: alguien
mira "Últimos movimientos", suma las filas a mano, le da distinto del saldo, y
concluye que la app está rota. No faltaba ningún gasto — faltaba el pago que
había puesto el contador casi en cero.

Van como un tipo aparte (`Movimiento` en [`movements.ts`](src/lib/movements.ts))
y **no** mezclados dentro de `Expense`: un pago no es consumo, y si entrara como
gasto, cualquier función que suma gastos lo contaría. Se mezclan recién al
dibujar. Con la misma fecha el pago va primero, porque saldar es lo último que
se hace en un día. Y no se puede abrir: se borra desde el historial de Ajustes,
que es donde vive.

### Comparar meses sin mentir

En Inicio, debajo de lo gastado, va la variación contra el mes pasado. Mientras
el mes está en curso **se compara hasta el mismo día**, no contra el mes entero.

Salió del uso real: el 2 de noviembre la app decía *"↓ 96% vs mes pasado"*
porque comparaba dos días contra los treinta y uno de octubre. Ese cartel iba a
aparecer los primeros días de todos los meses, no significaba nada y encima
asustaba — de hecho fue lo que hizo sospechar que el balance estaba roto.

Cuando la comparación es parcial, el texto lo dice: *"vs lo mismo del mes
pasado"*. Y si el mes anterior tiene menos días que hoy (hoy 31, febrero), se
toma entero, que es lo más parecido que existe.

### Ayudas para no olvidarse de anotar

El que no anota un gasto compartido pierde plata: pagó y nunca reclamó la parte
del otro. Contra eso hay tres cosas hechas, atacando las dos mitades del problema
—la fricción de cargarlo y la falta de un disparador—:

1. **Atajos de fecha** (`Hoy · Ayer · Anteayer · Otra fecha`). Anotar dos días
   tarde cuesta un toque en vez de abrir un calendario. La fecha correcta importa:
   es la que ordena la lista y la que decide en qué mes cae el gasto.
2. **Nombre opcional.** Con una categoría elegida alcanza: el gasto se guarda
   como "Supermercado". Cada campo que se puede saltear es un gasto menos que
   queda sin cargar.
3. **Recordatorio blando en Inicio.** Si hace 3 días o más que no cargás nada,
   aparece una tarjeta con el botón al lado. Cuenta desde la última vez que
   *anotaste*, no desde el último gasto, e ignora los recurrentes —que se cargan
   solos y taparían justamente el olvido que hay que avisar—. Ver
   `daysSinceLastEntryBy` en [`src/lib/stats.ts`](src/lib/stats.ts).

Lo que **no** se hizo, y por qué: recordatorios por geolocalización al salir del
supermercado. En una PWA el geofencing en segundo plano no es confiable en iOS y
gasta batería en Android; prometería algo que fallaría la mitad de las veces.

### Sin señal

Lo que anotás en la fila del súper se ve al instante y viaja solo cuando vuelve
la conexión. Cada operación lleva una clave de idempotencia generada en el
celular, así que un reintento nunca duplica el gasto. La app también guarda una
copia local del último estado, para abrir y mostrar el balance sin esperar la red.

### Préstamos entre las dos personas

Cuando uno le presta plata al otro, eso mueve el balance pero **no es consumo**.
Sumarlo al total del mes diría que gastaron el doble y arruinaría justo el
gráfico que sirve para decidir dónde recortar.

Por eso cada movimiento tiene un `kind`:

| | Balance | Estadísticas de gasto | Lo ve el otro |
|---|---|---|---|
| `expense` | sí | sí | sí |
| `loan` | **sí** | **no** | sí |
| `personal` | **no** | solo en las tuyas | **no** |

En la pantalla de carga es el interruptor de arriba de todo:
**Compartido | Personal | Préstamo**.
Al elegir préstamo desaparecen la categoría, el editor de división y la sección
—un préstamo no se divide, es 100% de quien lo recibe— y queda una sola frase:
*"Ana te presta $50.000"*. Al guardar se resuelve como el 100% para el que la
recibe, así que usa exactamente el mismo motor de reparto y de balance que
cualquier otro movimiento; lo único distinto es cómo se lo cuenta.

En Gastos, el encabezado del mes muestra el total gastado y, aparte,
`+ $X en préstamos`. En Estadísticas aparece una línea aclarando cuánto quedó
afuera del cálculo.

### Gastos personales, y qué quiere decir "privado"

Además de la plata de los dos, cada uno puede anotar la suya: el café, la ropa,
la peluquería. Sirve para llevar el control individual sin negociarlo con el
otro — quien quiere anotar hasta el último peso puede, y a la otra persona esa
lista no le aporta nada.

**Privado acá significa que la fila no sale del servidor**, no que la pantalla no
la dibuje. La policy de `expenses` lleva la condición:

```sql
using (
  public.is_group_member(group_id)
  and (kind is distinct from 'personal' or created_by = auth.uid())
)
```

El otro no recibe esos gastos ni consultando la API a mano, ni por el canal de
tiempo real, ni en su CSV. La misma condición está repetida —vía
`can_see_expense()`, para que no pueda desincronizarse— en las partes
(`expense_shares`) y en el historial (`expense_audit`), que guarda una copia
entera de cada gasto y habría dejado leer *"Alfajor $1.200"* por la puerta de al
lado.

Y tampoco se filtra por el total: un gasto personal es el 100% de quien lo anotó,
así que aporta exactamente **cero** al balance. No queda un número que delate que
existió. La base lo garantiza con un *constraint trigger* diferido
(`assert_personal_is_solo`): un gasto personal tiene una sola parte, del dueño,
por el total, y lo pone quien lo anota.

**Los tres alcances.** En Gastos el interruptor filtra:
`Compartidos · Personales · Todos`, y cada fila sigue mostrando lo que costó la
cosa. En Estadísticas responde otra pregunta: `Compartido · Personal · Todo lo
mío`, y ahí *"Todo lo mío"* es **mi parte** de lo compartido más mis personales —
un súper de $40.000 a medias entra como $20.000. Por eso los dos terceros botones
se llaman distinto: son dos preguntas distintas y compartir nombre las mezclaría.

La proyección la hace `toMyShare()`, que reescribe cada gasto dejando solo la
parte de uno para poder pasarlo por las mismas funciones de agregación. Lo que
devuelve **no es un gasto de verdad** y nunca se manda de vuelta al servidor.

**El desglose por categoría** respeta eso a propósito. Tocar una barra de *En
qué se va la plata* abre sus gastos, y cada uno se puede editar ahí mismo. El
total de arriba sale de la proyección, para coincidir con la barra tocada; la
lista sale de los gastos **reales**. Si la lista usara los proyectados, abrir
*Cortina $80.000* desde *Todo lo mío* cargaría $40.000 en el editor, y al
guardarlo reescribiría el gasto de los dos con la mitad.

**Las categorías las crea cada grupo.** Durante las primeras semanas la app tenía
`addCategory` en el store pero ninguna pantalla que lo usara: las diez de fábrica
eran las únicas posibles, y lo que no entraba terminaba en *Otros* o *Sin
categoría* — 94% del gráfico en el uso real. Ahora se crean en dos lugares: con
**+ Nueva** al anotar un gasto (que es donde uno se da cuenta de que falta, y la
deja elegida), y en **Ajustes → Categorías**.

**El ícono se propone solo.** Escribís "Carnicería" y aparece 🥩; "Verdulería",
🥦; "Nafta", ⛽. Son 94 íconos elegidos a mano —no el set entero de Unicode,
donde no se encuentra nada— con su nombre en castellano y sinónimos de acá
(*kiosco*, *bondi*, *expensas*, *mate*), agrupados y con buscador. La búsqueda
compara por prefijo de palabra: "carn" encuentra carnicería, pero "uper" no
trae supermercado, porque entonces cualquier cosa traería cualquier cosa.

Apenas la persona toca un ícono, el nombre deja de proponerle otro: si no,
seguir escribiendo le pisaría el que eligió.

No hay borrar: una categoría borrada deja sus gastos sin categoría, que es el
problema que esto resuelve. **Archivar** la saca de la lista para elegir y deja
los gastos viejos con su nombre en el gráfico. Los nombres se comparan sin
mayúsculas ni tildes (`Educación` = `educacion`), y uno repetido ofrece usar la
existente —o restaurarla, si estaba archivada— en vez de duplicarla.

Dos detalles de `CategorySheet`:

- La hoja guarda solo *qué* categoría está abierta, no sus gastos. Si desde ahí le
  ponés categoría a uno, sale de la lista en el momento — que es justo como se
  limpia *Sin categoría*.
- Cada fila del ranking lleva una **lista** de categorías, no un id. La fila
  *Otras N* junta las que no entran en el gráfico y usa `null`, el mismo valor
  que *Sin categoría*: con un id suelto, tocar *Otras 3* mostraría los gastos sin
  categoría.

Los personales quedan fuera de Inicio entero (es la cuenta de a dos), del aviso
de *"hace días que no anotás"* —anotar tu café no dice nada sobre si el súper de
los dos quedó anotado— y de los dos gráficos que comparan a las dos personas, que
si los incluyeran se verían distintos en cada teléfono y dejarían de comparar
nada.

Las invariantes están fijadas en [`tests/personal.test.ts`](tests/personal.test.ts),
incluido el caso de una fila mal formada: si alguna vez se cuela una, el síntoma
no puede ser que el balance mienta. Y la promesa de privacidad se prueba contra
un Postgres de verdad en [`tests/sql.test.ts`](tests/sql.test.ts): Ana consulta
las tablas a mano, con su sesión, y no encuentra nada.

### Probar el SQL sin Supabase

Esta parte existe por un error concreto. El trigger de gastos personales usaba
`min(user_id)` sobre un `uuid`; **Postgres no tiene `min()` para ese tipo**
(sí para números, texto y fechas), así que todo gasto personal fallaba con
*"function min(uuid) does not exist"*. El cliente estaba probado de punta a
punta; el SQL viajó a producción sin haberse ejecutado una sola vez, porque la
única base era la de producción.

[`tests/helpers/pg.ts`](tests/helpers/pg.ts) arranca **PGlite** —Postgres
compilado a WebAssembly— en un segundo, sin Docker ni servidor, y le corre las
seis migraciones tal cual están en `supabase/migrations/`. Reproduce ese error
exacto, que es la prueba de que sirve.

Dos detalles que lo hacen valer:

- **`auth.uid()` sale de una variable de sesión**, así que un test puede decir
  "ahora mira Ana" y consultar lo mismo con otros ojos.
- **Las consultas corren con `set role authenticated`**, no como superusuario.
  Un superusuario se saltea la RLS entera: sin ese `set role`, los tests de
  privacidad pasarían siempre y no estarían midiendo nada.

Lo que el harness **no** cubre: PostgREST, el canal de realtime y el motor de
auth son de Supabase, no de esta app. Lo que sí cubre —tablas, policies,
triggers y funciones— es donde aparecieron los errores.

### Tu cuenta: lo que sale y lo que queda

La app respondía dos preguntas —*cuánto nos debemos* y *en qué se nos va la
plata*— y le faltaba la más terrenal: **cuánto me queda**.

Son dos números distintos y confundirlos es justo lo que hace creer que hay
plata que no hay. Con un súper de $50.000 a medias, una cena de $40.000 a
medias y $10.000 de gasto personal, todo puesto por vos:

| | |
|---|---|
| **Salió de tu cuenta** | $100.000 — todo lo que pusiste, entero |
| **Te costó** | $55.000 — tu parte |
| **Te vuelve** | $45.000 — cuando el otro salde |

Los tres viven en una sola tarjeta en **Estadísticas → Todo lo mío**, y *te
vuelve* no se calcula aparte: es la resta de los otros dos. Un número menos que
pueda contradecir a los demás.

En **Personal** la misma tarjeta aparece reducida a un solo número —*Disponible*—
porque mirando en qué se te va lo tuyo, la pregunta que sigue es siempre cuánta
plata te queda. Es la misma `CashCard` con `compact`, no una segunda versión: dos
copias del mismo número terminan discrepando el día que se toca una sola. Ahí
solo aparece si la app sabe de algún ingreso.

**"Salió de tu cuenta" no necesita configurar nada**: sale de datos que la app
ya tenía. Lo que hubo que agregar es la plata que entra.

#### El sueldo no se pisa

Si el sueldo fuera un número que se sobrescribe, el día que te aumentan la app
recalcularía marzo con el sueldo de agosto y diría que ese mes sobró plata que
nunca existió. Es el mismo error que guardar el balance en vez de derivarlo.

Entonces cada cambio es **una fila con su fecha de vigencia**, y el sueldo de un
mes es el de la fila vigente más reciente:

| Desde | Sueldo |
|---|---|
| enero 2026 | $2.000.000 |
| agosto 2026 | $2.400.000 |

Cambiarlo **agrega**; corregir un error **edita la fila de ese período**. La
vigencia es mensual —`starts_on` es siempre día 1, y la base lo exige— para que
un aumento del 15 de agosto no deje en duda con qué sueldo se calcula ese mes.

Además del sueldo se pueden anotar **ingresos sueltos**: un freelance, el
aguinaldo, una devolución.

#### Lo que el número NO es

*Te queda* es **de este mes y no arrastra saldo**. No dice ser tu saldo
bancario: la app no ve tu cuenta, no sabe del efectivo ni de lo que movés por
fuera, y un número que se hace pasar por eso sería peor que no tenerlo.

Cuando no entró nada que la app conozca, `leftCents` es `null` y no cero — cero
diría *"este mes no cobraste"*, y la verdad es *"la app no sabe"*. Ahí la tarjeta
muestra igual lo que salió, que es el dato que no depende de nada.

**Alcanza con que haya entrado algo, sueldo o no.** Al principio esto estaba
atado al sueldo, y dejaba afuera a cualquiera que facture en vez de cobrar uno:
por muchos ingresos que anotara, nunca veía el número, y el ingreso recién
cargado no aparecía en ninguna pantalla. Lo que el otro devuelve al saldar no
cuenta como ingreso: es plata que vuelve, no plata que entró.

Saldar mueve plata de verdad: entra si te pagan, sale si pagás. Los dos casos
cuentan.

#### Privado

Un sueldo no es un dato de la pareja. La policy es más simple que la de los
gastos personales porque no hay nada que compartir:

```sql
using (user_id = auth.uid())
```

Probado en [`tests/sql.test.ts`](tests/sql.test.ts): el otro consulta las tablas
a mano, con su sesión, y cuenta cero filas. Tampoco puede cargarle un sueldo a
nadie más.

### Avisos al celular

La notificación del sistema cuando el otro anota un gasto, con la app cerrada.
Es Web Push, y es **la única pieza de la app que corre fuera del navegador**:
una notificación con la app cerrada tiene que salir de un servidor con la clave
privada VAPID.

```
anotás un gasto
  → el cliente llama a la Edge Function con el id
  → la función le pregunta a push_payload_for_expense() a quién avisar
  → cifra un mensaje por dispositivo y lo manda
  → el service worker lo recibe y lo muestra
```

**La función no decide nada.** La decisión vive en SQL
([`0005_push.sql`](supabase/migrations/0005_push.sql)) por dos razones: la regla
de privacidad ya está escrita ahí y duplicarla en TypeScript sería tener dos
versiones de la misma regla; y en SQL se puede probar, mientras que la función
corre en Deno y no hay dónde ejecutarla salvo producción.

`push_payload_for_expense()` devuelve vacío —y entonces no pasa nada— cuando:

- **el gasto es personal.** Avisar filtraría por la pantalla de bloqueo todo lo
  que la policy protege, y ahí lo lee cualquiera que agarre el teléfono sin
  desbloquearlo. Es el peor lugar posible para una fuga, y está fijado con un
  test que se llama exactamente así.
- **lo anotó otro.** Nadie dispara avisos a nombre de otra persona.
- **el gasto no existe o está borrado.**

La suscripción es **por aparato**: el celular y la compu son dos filas. Apagar
los avisos en un teléfono es borrar su fila, así que la suscripción *es* el
interruptor y no hace falta una preferencia aparte.

**El estado se pregunta de los dos lados.** El navegador puede tener la
suscripción y el servidor no tener la fila —pasa si se cierra la app justo
después de dar el permiso, antes de que termine de guardarse— y ahí la pantalla
decía "encendido" mientras no llegaba ningún aviso: todo parece bien y nada
funciona. Ahora `estadoAvisos()` consulta la fila y, si falta, la vuelve a
guardar sola: el permiso ya está dado y la suscripción es válida, no hay nada
que preguntarle a nadie. Sin red se queda con lo que dice el navegador, porque
decir "apagado" a alguien que no puede arreglarlo es la misma mentira al revés.

**El botón "Probar"** se manda un aviso a uno mismo y devuelve a cuántos
aparatos salió. Ese número separa dos problemas que se ven igual: cero es que
este teléfono no quedó suscrito; uno o más es que el servidor lo mandó bien y el
problema está en el teléfono (permiso de Android, ahorro de batería). Sin él,
cada intento necesita dos personas, dos teléfonos y un gasto de verdad.

El aviso se dispara desde `flushOutbox()` y no desde `addExpense()`, porque ese
es el único punto donde el gasto llegó de verdad al servidor: uno cargado sin
señal avisa cuando vuelve la conexión, no antes.

El código del service worker vive en [`public/push-sw.js`](public/push-sw.js) y
se engancha con `workbox.importScripts`. Workbox escribe su propio archivo, así
que editarlo a mano se perdería en el próximo build.

#### Ponerlo a andar

1. **Generar las claves VAPID** (una vez, en cualquier máquina):

   ```bash
   npx web-push generate-vapid-keys
   ```

   Salen dos: la pública identifica al servidor que manda y es pública por
   diseño; **la privada no va al repositorio ni a ninguna variable con prefijo
   `VITE_`**, que garantiza exposición al navegador.

2. **Supabase → Edge Functions → Secrets**, agregar:

   | Nombre | Valor |
   |---|---|
   | `VAPID_PUBLIC_KEY` | la pública |
   | `VAPID_PRIVATE_KEY` | la privada |
   | `VAPID_SUBJECT` | `mailto:tu@email` |

   `SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY` los inyecta Supabase solo.

3. **Desplegar la función.** Con CLI: `supabase functions deploy notificar-gasto`.
   Sin CLI: **Edge Functions → Deploy a new function → Via Editor**, nombre
   `notificar-gasto`, y pegar
   [`supabase/functions/notificar-gasto/index.ts`](supabase/functions/notificar-gasto/index.ts).

4. **Vercel → Settings → Environment Variables**: `VITE_VAPID_PUBLIC_KEY` con la
   pública, tipo **Config** (no Secret: el prefijo `VITE_` garantiza que va al
   navegador, y Vercel rechaza marcarla como secreta).

5. Cada uno entra a **Ajustes → Avisos en este teléfono → Activar** y acepta el
   permiso del navegador.

En Android funciona con la app instalada o no. En iPhone hace falta instalarla
primero (Compartir → Agregar a inicio) y abrirla desde ahí; es una restricción
de Safari, no de la app.

### El recordatorio diario

*"¿Anotaste lo de hoy?"* a la hora que elijas, con la app cerrada. Sale del
problema original: anotar el súper dos días después, o no anotarlo. La app ya
avisaba dentro de la pantalla, pero ese
aviso solo lo ve quien abre la app — justamente el que no necesita que le
recuerden.

**La regla que lo hace útil en vez de molesto: si ese día ya anotaste algo, no
suena.** Un recordatorio que aparece todos los días a la misma hora, hayas
anotado o no, se apaga a la semana.

No cuentan como "ya anotaste":

- **los gastos personales** — anotar tu café no dice nada sobre si el súper de
  los dos quedó anotado, que es lo único que este recordatorio vigila;
- **los recurrentes** — se cargan solos y taparían el olvido justo el día que
  hay que avisar.

Es el mismo criterio que ya usaba `daysSinceLastEntryBy()` en el cliente.

#### `claim_reminder_targets()`

Se llama *claim* y no *get* porque **marca mientras devuelve**: el `UPDATE …
RETURNING` es atómico, así que dos corridas del cron pisándose no pueden
reclamar a la misma persona dos veces. Si fuera un `SELECT` y después un
`UPDATE`, entre las dos consultas cabe un segundo aviso.

La hora se guarda como **entero, no como `time`**: el cron corre en hora en
punto, así que los minutos no cambiarían nada y en cambio traen el problema de
la ventana que cruza la medianoche. Comparar horas enteras es trivialmente
correcto. El huso lo manda el navegador —`Intl.DateTimeFormat().resolvedOptions()`—
porque la base no puede asumir Buenos Aires.

#### El cron no tiene sesión

Supabase Cron llama a la Edge Function con la anon key y nada más, así que
`auth.getUser()` no devuelve usuario y el pedido chocaría contra el 401. Por eso
ese camino se autoriza con `CRON_SECRET`, un secreto propio de la función que
se compara **antes** de mirar la sesión. Sin ese header, esa rama no existe
para nadie.

#### Ponerlo a andar

1. Correr [`0006_recordatorios.sql`](supabase/migrations/0006_recordatorios.sql).
2. Agregar el secreto `CRON_SECRET` (cualquier cadena al azar larga) en
   **Edge Functions → Secrets**, y volver a desplegar la función.
3. **Integrations → Cron → Create job**: cada hora en punto (`0 * * * *`),
   tipo *Supabase Edge Function*, apuntando a `notificar-gasto`, timeout 10000 ms
   y **dos** headers:

   | Name | Value |
   |---|---|
   | `Authorization` | `Bearer <anon key>` |
   | `x-cron-secret` | el valor de `CRON_SECRET` |

   El primero es el que suele faltar, y falla de la peor manera: **la puerta de
   entrada de Supabase devuelve 401 antes de arrancar la función**, así que en
   los logs de la función no queda ni una línea y parece que el cron no corriera.
   Cuando pase eso, el lugar donde mirar es `net._http_response`, que sí guarda
   el código de respuesta:

   ```sql
   select id, status_code, error_msg, created
   from net._http_response order by created desc limit 10;
   ```

   Requiere las extensiones `pg_cron` y `pg_net`, que la propia pantalla ofrece
   habilitar. Ojo con `cron.job_run_details`: dice `succeeded` en cuanto el
   pedido queda encolado, no cuando el otro lado contesta.
4. Cada uno elige su hora en **Ajustes → Avisos → Recordatorio diario**.

El job corre 24 veces por día y casi siempre no hace nada: solo actúa en la hora
de alguien que además no anotó. Es barato a propósito — la alternativa es un job
por persona y por hora, que hay que mantener cada vez que alguien cambia la
hora.

### El sistema visual

**La tesis: esta app no tiene un lado bueno y uno malo. Tiene dos lados.** Que te
deban plata no es ganar y deberla no es perder — es una cuenta entre dos personas
que viven juntas. Por eso no hay verde ni rojo en el balance, que es el reflejo
automático de cualquier app de bancos y acá sería semánticamente falso.

De ahí sale todo lo demás:

- **El color dice quién, no qué tan bien.** Un color por persona, el mismo en la
  balanza, en el punto de quién pagó, en las barras de estadísticas y en el
  reparto. La app en sí es neutra —tinta sobre papel, botones negros— y el color
  se lo ponen las dos personas. El rojo queda reservado para lo que de verdad es un
  problema. Ver [`src/lib/identity.ts`](src/lib/identity.ts).
- **La balanza es la firma.** En Inicio, un brazo con un fulcro se inclina hacia
  quien puso más plata; cuando están a mano queda horizontal. Es la única pieza
  con peso visual de la app y la que responde de un vistazo la pregunta que la
  app existe para responder. La inclinación es proporcional a la deuda medida
  contra el gasto del mes, y no lleva ninguna cifra encima: el número exacto está
  escrito arriba, y poner otro sobre el dibujo sería precisión inventada.
- **Plata en monoespaciada, siempre.** Los montos se alinean en columna y no
  bailan cuando cambian, como en un libro de cuentas de verdad.
- **Menos cajas, más reglas.** Fuera del balance no hay tarjetas: las secciones se
  separan con una regla y un rótulo, que es como se lee una cuenta.
- **El modo oscuro no es negro.** Es la misma hoja de papel de noche: un carbón
  tibio (`#201e1a`) con la temperatura del papel claro. Con negro puro el fondo
  desaparece en una pantalla OLED, las tarjetas dejan de leerse como objetos
  apoyados sobre algo y la app se siente un vacío. En Ajustes → Apariencia se
  puede forzar claro u oscuro; la elección es de ese teléfono y no de la persona,
  así que vive en `localStorage` y no en la base. Ver
  [`src/lib/theme.ts`](src/lib/theme.ts) y el script del `<head>` en
  [`index.html`](index.html), que la aplica antes del primer pintado para que no
  haya un destello blanco al abrir.

**Tipografía: Chivo y Chivo Mono**, de [Omnibus-Type](https://www.omnibus-type.com),
una fundición de Buenos Aires. Se autoalojan en `public/fonts/` en vez de cargarse
desde Google Fonts: los archivos de otro dominio no los guarda el service worker y
la app sin señal quedaría sin tipografía.

La paleta de las dos personas está validada para daltonismo y contraste en ambos
modos (separación CVD ΔE 28.8 en claro y 27.5 en oscuro, contra un piso de 8;
las dos pasan 3:1 sobre su superficie). Cada gráfico trae además leyenda,
*tooltip* y una tabla con los números, para que el color nunca sea el único
portador de la información.

---

## Ideas a futuro (todavía no implementadas)

- **Secciones especiales, como vacaciones:** con fechas, presupuesto y moneda
  propia. Las tablas ya lo contemplan; falta la pantalla.
- **Anotar un gasto por mensaje** (Telegram o WhatsApp): un modelo de lenguaje lo
  interpreta y la persona lo confirma antes de guardarlo.
- **Compartir hacia la app:** mandarle un ticket o un mail desde el botón
  "Compartir" del celular.
- **Foto del ticket** guardada junto al gasto.
- **Presupuesto por categoría,** con un aviso al llegar al 80%.
- **Deshacer un borrado:** la función ya existe en la base; falta el botón.
