# Sustento Matemático y Referencias Bibliográficas Verificadas

Capítulos cortados guardados localmente en `Libros/extractos/` (excluido en `.gitignore`).

## 1. Fuentes primarias analizadas
1. **Groover, M. P.** — *Fundamentals of Modern Manufacturing: Materials, Processes, and Systems* (5th ed.).
   - Extractos: Cap. 5 (`Dimensions, Surfaces`), Cap. 20 (`Theory of Metal Machining`), Cap. 21 (`Machining Operations and Machine Tools`), Cap. 22 (`Cutting-Tool Technology`), Cap. 23 (`Economic and Product Design Considerations`), Cap. 37.3 (`Computer Numerical Control`).
2. **Boothroyd, G. & Knight, W. A.** — *Fundamentals of Metal Machining and Machine Tools* (2nd ed., 1989).
   - Extractos: Sec. 1.2 (ISO 841), Sec. 1.6 (`Machining Equations`, Tablas 1.1–1.5, Fig. 1.50), Sec. 2.5 (`Specific Cutting Energy`), Sec. 5.5 (`Surface Roughness`, Tabla 5.5 ISO N1–N12), Cap. 7 (`Nomenclature of Cutting Tools`, ISO 3002), Sec. 11.7 (`NC Machines`), Nomenclatura.
3. **Bagnall, R.** — *Beginner's Guide to CNC Machining in Wood* (EPUB).
   - Uso exclusivamente pedagógico del Cap. 1 y Glosario (home vs work zero, flujo CAD/CAM/G-code). No se usa para ecuaciones metalmecánicas.

---

## 2. Ecuaciones de torneado implementadas en `src/engine/formulas/turning.ts`

Unidades canónicas internas del motor: `mm`, `s`, `rpm`, `rad`. Las ecuaciones del registro convierten explícitamente a las unidades de ingeniería estándar de taller (`m/min`, `mm/min`, `cm³/min`, `µm`, `min`, `kW`).

| ID | Ecuación | Estatus | Unidad | Cita verificada |
|---|---|---|---|---|
| `turning.spindle_rpm` | $n = \dfrac{1000 \cdot V_c}{\pi \cdot D}$ | `exact` | `rpm` | Groover Ec. (21.1) |
| `turning.cutting_speed` | $V_c = \dfrac{\pi \cdot D \cdot n}{1000}$ | `exact` | `m/min` | Groover Ec. (21.1) |
| `turning.feed_rate` | $v_f = f \cdot n$ | `exact` | `mm/min` | Groover Ec. (21.3) |
| `turning.mrr_exact` | $Q_{\text{exact}} = \dfrac{\pi}{4}(D_0^2 - D_f^2) \cdot \dfrac{v_f}{1000}$ | `exact` | `cm³/min` | Boothroyd Tabla 1.4: $\pi f a_p n_w (d_m + a_p)$ (OD) / $(d_m - a_p)$ (ID) |
| `turning.mrr_approx` | $Q_{\text{approx}} = V_c \cdot a_p \cdot f$ | `approximate` | `cm³/min` | Groover Ec. (21.6) (asume $a_p \ll D_0$) |
| `turning.surface_roughness_rmax` | $R_{\max} \approx \dfrac{f^2}{8 \cdot r_\varepsilon} \cdot 1000$ | `approximate` | `µm` | Aproximación parabólica ideal, $f \ll r_\varepsilon$ |
| `turning.surface_roughness_ra` | $R_a \approx \dfrac{f^2}{32 \cdot r_\varepsilon} \cdot 1000$ | `approximate` | `µm` | Groover Ec. (23.1) (`0.03125`) vs Boothroyd Ec. (5.6) (`0.0321`, diff. 2.7% por integración circular exacta) |
| `turning.cutting_time` | $t_c = \dfrac{L_c}{v_f}$ | `exact` | `min` | Groover Ec. (21.4) |
| `turning.cutting_power` | $P_c \approx \dfrac{a_p \cdot f \cdot V_c \cdot k_c}{60000}$ | `empirical-reference` | `kW` | Groover Ec. (20.17)–(20.21) y Tabla 20.2 |
| `turning.motor_power` | $P_{\text{motor}} = \dfrac{P_c}{\eta}$ | `empirical-reference` | `kW` | Groover Ec. (20.19) ($E \approx 0.90$) / Boothroyd Ec. (1.46) ($\eta_m \approx 0.70$–$0.85$) |

### Notas de consistencia dimensional
- **MRR aproximado**: $(V_c [\text{m/min}])(a_p [\text{mm}])(f [\text{mm/rev}]) = 1000 \cdot V_c \cdot a_p \cdot f \; [\text{mm}^3/\text{min}] = V_c \cdot a_p \cdot f \; [\text{cm}^3/\text{min}]$. El factor $1000$ de $\text{m}\to\text{mm}$ se cancela exactamente con $1000$ de $\text{mm}^3\to\text{cm}^3$.
- **MRR exacto**: $(D_0^2 - D_f^2) = 4 a_p (D_0 - a_p) = 4 a_p (d_m + a_p)$ en cilindrado exterior, por lo que $\frac{\pi}{4}(D_0^2 - D_f^2) v_f = \pi f a_p n (d_m + a_p)$, idéntico a Boothroyd Tabla 1.4.
- **Potencia de corte**: $U = k_c / 1000$ en $\text{J/mm}^3$ ($\text{N}\cdot\text{m/mm}^3$). Con $a_p, f$ en $\text{mm}$, $V_c$ en $\text{m/min}$ y $k_c$ en $\text{N/mm}^2$ ($\text{MPa}$): $P_c [\text{W}] = \frac{a_p f V_c k_c}{60}$, luego $P_c [\text{kW}] = \frac{a_p f V_c k_c}{60000}$.

---

## 3. Valores de referencia de energía específica (Groover Tabla 20.2)
Condición base: herramienta aguda y espesor de viruta no deformada $t_0 = 0.25\text{ mm}$ (ver Fig. 20.14 para factor de tamaño y desgaste $1.00$–$1.25$).

| Material | Dureza HB | $U$ ($\text{J/mm}^3$) | $k_c$ orientativo ($\text{MPa}$) |
|---|---|---|---|
| Acero al carbono | 150–200 | 1.6 | 1600 |
| Acero al carbono | 201–250 | 2.2 | 2200 |
| Acero al carbono | 251–300 | 2.8 | 2800 |
| Acero aleado | 200–250 | 2.2 | 2200 |
| Acero aleado | 351–400 | 4.4 | 4400 |
| Acero inoxidable | 150–250 | 2.8 | 2800 |
| Fundición gris | 125–175 | 1.1 | 1100 |
| Fundición gris | 175–250 | 1.6 | 1600 |
| Aluminio | 50–100 | 0.7 | 700 |
| Aleaciones de aluminio | 100–150 | 0.8 | 800 |

Estos valores se incluyen como `kcRefMpa` en `src/data/materials/isoMaterials.ts` y siempre llevan el aviso educativo orientativo. La Fig. 1.50 de Boothroyd justifica el parámetro opcional Kienzle $k_c = k_{c1.1} h^{-m_c}$ para mejoras futuras en Fase 5+.

---

## 4. Clases de rugosidad ISO (Boothroyd Tabla 5.5) y tolerancias (Groover Tabla 23.2)
- **ISO N-grades ($R_a$ en µm)**: `N1: 0.025`, `N2: 0.05`, `N3: 0.1`, `N4: 0.2`, `N5: 0.4`, `N6: 0.8`, `N7: 1.6`, `N8: 3.2`, `N9: 6.3`, `N10: 12.5`, `N11: 25`, `N12: 50`.
- **Torneado/mandrinado típico (Groover Tabla 23.2)**: $D < 25\text{ mm}$: $\pm 0.025\text{ mm}$; $25 \le D \le 50\text{ mm}$: $\pm 0.05\text{ mm}$; $D > 50\text{ mm}$: $\pm 0.075\text{ mm}$; $R_a$ típico $0.8\text{ µm}$.
- **Razón real/ideal $r_{ai}$ (Groover Ec. 23.2 y Fig. 23.2)**: $R_a = r_{ai} R_i$, donde a baja velocidad de corte en metales dúctiles $r_{ai}$ aumenta por filo recrecido (BUE).

---

## 5. Ejes ISO 841 y nomenclatura de herramienta ISO 3002 (Boothroyd)
- **Fig. 1.2(a) movimiento herramienta**: $X, Y, Z$ lineales; $A, B, C$ rotaciones derechas.
- **Fig. 1.2(b) movimiento pieza**: $X', Y', Z', A', B', C'$ con sentido opuesto (fundamental para fresadora 5 ejes *trunnion* A/C en Fase 4).
- **Tabla 7.1 ISO 3002**: ángulo de posición $\kappa_r$ (`KAPR`), inclinación $\lambda_s$, ángulo de ataque $\gamma_n$, incidencia $\alpha_n$, punta $\varepsilon_r$.
- **Nota para Fases 3–4**: Groover Ec. (21.7)–(21.20) y Boothroyd Tabla 1.4 ya contienen las ecuaciones exactas de aproximación de broca $A = 0.5 D \tan(90^\circ - \theta/2)$, planeado, fresado periférico y espesor medio de viruta.
