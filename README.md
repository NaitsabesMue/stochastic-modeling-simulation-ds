# Stochastic Modeling and Simulation for Data Science

**2026/27 · Six three-hour sessions**

Would another agent shorten the queue at a bank’s call centre? You’ll use the AnonymousBank call records to build a simulation in Python and see how well it reproduces what the bank observed. Over the course, you’ll model arrivals, service times and how long callers are willing to wait. You’ll compare staffing options and explain how much confidence you have in the results.

You should know basic Python. Some probability and statistics will help.

## Before the first session

1. Fork this repository on GitHub and clone your fork. The first notebook shows how to get course updates and set up a local Python environment. [Week 1 notebook and setup](notebooks/lecture1_poisson_warmup.ipynb)
2. Open a copy of the notebook in `students/`. If you use Jupyter, launch it from the repository root. VS Code or another editor that runs Python notebooks is fine.
3. Keep your notebook copies, answers and notes in `students/`. Git ignores this folder. Never commit or push your work.

## In class

- **Lecture.** Close your screen, turn off your phone and save side conversations for the lab.
- **Lab.** Work on your own computer. You can discuss the exercises with your group. Write your own code and answers.

During the lab, you can ask an LLM for a test case or use it to examine a step in an argument. Check any suggestion with a calculation, a Python test or an independent source. Be ready to explain the reasoning yourself. Keep raw call records and student work out of your prompts.

## Evaluation

**Thursday 3 December 2026, 2:00–5:00 p.m.**

- **2:00–2:10 p.m.** Complete an individual multiple-choice quiz.
- **2:10–4:55 p.m.** Work in a group of up to three on a real-world problem. Use the modelling and simulation methods from the course to investigate the problem and explain what your results show. [Group case: one truck to keep bikes and docks available](evaluation/bike_share/ASSIGNMENT.md)
- **4:55–5:00 p.m.** Answer five multiple-choice questions on the group case individually on paper, with devices put away. Some ask you to trace a few events by hand.

The Week 1 entrance diagnostic was ungraded.

## Slides and notebooks

| Week | Topic | Slides | Notebook |
| --- | --- | --- | --- |
| 1 | Test a Poisson model for call arrivals | [Slides](slides/lecture1_motivation.pdf) | [Lab](notebooks/lecture1_poisson_warmup.ipynb) |
| 2 | Build a queue simulator and explore what happens as demand grows | [Slides](slides/lecture2_queue_basics.pdf) | [Lab](notebooks/lecture2_queueing.ipynb) |
| 3 | Estimate how much another agent reduces waiting and measure the simulation error | [Slides](slides/lecture3_error_control_sensitivity.pdf) | [Lab](notebooks/lecture3_simulation_error_control.ipynb) |
| 4 | Fit service times and see how the choice of distribution affects waiting | [Slides](slides/lecture4_parameter_estimation.pdf) | [Lab](notebooks/lecture4_parameter_estimation.ipynb) |
| 5 | Model callers who hang up while waiting. Compare arrival and service models using the call log | [Slides](slides/lecture5_evaluation_exercise.pdf) | [Lab](notebooks/lecture5_evaluation_exercise.ipynb) |
| 6 | Check the model on December records and weigh adding, keeping or removing staff | [Slides](slides/lecture6_model_selection_optimisation.pdf) | [Lab](notebooks/lecture6_model_selection_optimisation.ipynb) |
| Project | Decide whether a dental clinic should hire a second dentist | [Slides](slides/lecture6_model_selection_optimisation.pdf) (pages 6–7) | [Starter](notebooks/project_dentist_clinic.ipynb) |

Open the Week 6 dashboards from your local copy of the repository. They work offline.

1. Fit the model on **1–14 November**, compare assumptions on **15–30 November**, then check the frozen model on **1–31 December**. See how the log reveals the number of agents available and which assumptions matter for the fit. [Model fit](dashboards/lecture6.html)
2. Read what the simulations support for Sunday–Thursday staffing and how uncertain each number is. Then test a staffing plan of your own on paired simulated days. [Staffing decision](dashboards/lecture6_simulation.html)
3. Watch callers arrive, wait, reach an agent or hang up through a whole day. After you rebuild the pages from the raw months, the viewer replays any recorded date beside the model’s version of it. [Queue viewer](dashboards/lecture6_queue.html)

## Project: should the dental clinic hire a second dentist?

From Week 6 you apply the same process to a new problem. A walk-in dental clinic has three treatment rooms and one dentist. The manager asks whether a second or a third dentist would pay off, and believes shorter waits would bring 20% more patients. Fit the inputs on weeks 1–4 of the clinic log, compare model choices on weeks 5–6 and check the frozen model on weeks 7–8. Then compare the staffing options on paired simulated days and report how uncertain the answer is.

Deliver the notebook, running from top to bottom, and at most five slides for the manager. Work in a copy in `students/`.

- [Starter notebook](notebooks/project_dentist_clinic.ipynb)
- [Data guide](data/dentist_clinic_guide.md) and [clinic log](data/dentist_clinic_log.csv). The data are synthetic and may be shared.

## Data for the labs

The AnonymousBank data come from the Technion SEE Lab. Weeks 1–4 use the files included here. In Week 1, each count records calls entering the automated phone menu during a 15-minute interval. [AnonymousBank dataset guide](data/anonymousbank_data_guide.md)

For Week 5 you’ll need `November1999.txt`. For Week 6 you’ll also need `December1999.txt`. Download the archive and extract both files into the Git-ignored `data/raw/` folder. [Download and setup instructions](data/README.md#rebuild-and-verify)
