// Plugins: Docker Pipeline, HTML Publisher, JUnit, Credentials Binding, Timestamper
// Agent: Linux with Docker + docker compose v2 (needed for TEST_ENV=local, which boots the whole stack)
// Credentials (create only the ones you use):
//   browserstack-creds | lambdatest-creds : Username/Password (EXECUTION != local)
//   qa-secrets-env : Secret file with DB_URL=... / KAFKA_* lines (TEST_ENV=qa and USE_SECRETS_FILE=true)

def runPlaywright(String cmd) {
    def binds = []
    if (params.EXECUTION == 'browserstack') {
        binds << usernamePassword(credentialsId: 'browserstack-creds', usernameVariable: 'CLOUD_USERNAME', passwordVariable: 'CLOUD_ACCESS_KEY')
    } else if (params.EXECUTION == 'lambdatest') {
        binds << usernamePassword(credentialsId: 'lambdatest-creds', usernameVariable: 'CLOUD_USERNAME', passwordVariable: 'CLOUD_ACCESS_KEY')
    }
    def useSecrets = (params.TEST_ENV != 'local' && params.USE_SECRETS_FILE)
    if (useSecrets) {
        binds << file(credentialsId: 'qa-secrets-env', variable: 'SECRETS_FILE')
    }
    def shellCmd = useSecrets ? ('cp "$SECRETS_FILE" .env.secrets && ' + cmd) : cmd
    def extraEnv = []
    if (params.TEST_ENV != 'local' && params.BASE_URL?.trim()) { extraEnv << "BASE_URL=${params.BASE_URL.trim()}" }
    withEnv(extraEnv) {
        if (binds) {
            withCredentials(binds) { sh shellCmd }
        } else {
            sh shellCmd
        }
    }
}

pipeline {
    agent any

    options {
        timestamps()
        timeout(time: 75, unit: 'MINUTES')
        disableConcurrentBuilds()          // the local stack uses fixed host ports
        buildDiscarder(logRotator(numToKeepStr: '30'))
    }

    parameters {
        choice(name: 'TEST_ENV',  choices: ['qa', 'local'], description: 'local = boot the full stack (Kafka, Postgres, services) on this agent; qa = test an already deployed stack (env/.env.qa or BASE_URL)')
        choice(name: 'EXECUTION', choices: ['local', 'browserstack', 'lambdatest'], description: 'local = browsers in the Playwright container; others = cloud grid (requires TEST_ENV=qa, the app must be publicly reachable)')
        choice(name: 'SUITE',     choices: ['all', 'ui', 'api', 'db', 'integration', 'smoke'], description: 'Which tests to run')
        choice(name: 'BROWSER',   choices: ['chromium', 'firefox', 'webkit'], description: 'Browser when EXECUTION=local')
        string(name: 'BASE_URL',  defaultValue: 'http://137.23.34.158:8080', description: 'Application URL for TEST_ENV=qa (ignored when TEST_ENV=local)')
        string(name: 'GREP',      defaultValue: '', description: 'Optional --grep filter, e.g. @smoke')
        booleanParam(name: 'USE_SECRETS_FILE', defaultValue: false, description: 'TEST_ENV=qa: load DB_URL / KAFKA_* from the qa-secrets-env secret file (enables DB + Kafka assertions)')
    }

    triggers { cron('H 2 * * 1-5') }   // nightly, weekdays

    environment {
        CI = 'true'
        PW_IMAGE = 'mcr.microsoft.com/playwright:v1.66.1-noble'   // keep in sync with package.json
        COMPOSE_PROJECT_NAME = "pw-${BUILD_NUMBER}"
        PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD = '1'
        TEST_ENV = "${params.TEST_ENV}"
        CLOUD_PROVIDER = "${params.EXECUTION == 'local' ? 'none' : params.EXECUTION}"
    }

    stages {
        stage('Validate') {
            steps {
                script {
                    if (params.EXECUTION != 'local' && params.TEST_ENV == 'local') {
                        error('Cloud browsers cannot reach a stack running on the Jenkins agent. Use TEST_ENV=qa with a publicly reachable BASE_URL.')
                    }
                }
            }
        }

        stage('Start stack') {
            when { expression { params.TEST_ENV == 'local' } }
            steps {
                sh 'docker compose --profile infra up -d --build --wait'
            }
        }

        stage('Install, typecheck & test') {
            steps {
                script {
                    def ui = params.EXECUTION == 'local' ? [params.BROWSER] : ['cloud-chrome', 'cloud-firefox', 'cloud-webkit']
                    def projects
                    switch (params.SUITE) {
                        case 'ui':          projects = ui; break
                        case 'api':         projects = ['api']; break
                        case 'db':          projects = ['db']; break
                        case 'integration': projects = ['integration']; break
                        default:            projects = ui + ['api', 'db', 'integration']
                    }
                    def args = projects.collect { "--project=${it}" }.join(' ')
                    def grep = params.GREP?.trim() ?: (params.SUITE == 'smoke' ? '@smoke' : '')
                    if (grep) { args += " --grep \"${grep}\"" }

                    // --network=host lets the container reach the compose stack on localhost
                    docker.image(env.PW_IMAGE).inside('--ipc=host --network=host -e HOME=/tmp') {
                        sh '[ -f package-lock.json ] && npm ci || npm install'
                        sh 'npm run typecheck'
                        runPlaywright("npx playwright test ${args}")
                    }
                }
            }
        }
    }

    post {
        always {
            junit testResults: 'reports/junit/*.xml', allowEmptyResults: true
            publishHTML(target: [
                reportDir: 'reports/html', reportFiles: 'index.html', reportName: 'Playwright Report',
                keepAll: true, alwaysLinkToLastBuild: true, allowMissing: true
            ])
            script {
                if (fileExists('allure-results')) {
                    docker.image(env.PW_IMAGE).inside('--ipc=host -e HOME=/tmp') {
                        sh 'npx allure generate ./allure-results || true'
                    }
                }
            }
            publishHTML(target: [
                reportDir: 'allure-report', reportFiles: 'index.html', reportName: 'Allure Report',
                keepAll: true, alwaysLinkToLastBuild: true, allowMissing: true
            ])
            archiveArtifacts artifacts: 'reports/**, test-results/**, allure-results/**, allure-report/**', allowEmptyArchive: true
            script {
                if (params.TEST_ENV == 'local') {
                    sh 'docker compose --profile infra logs --no-color --tail=300 > stack.log 2>&1 || true'
                    archiveArtifacts artifacts: 'stack.log', allowEmptyArchive: true
                    sh 'docker compose --profile infra down -v || true'
                }
            }
            sh 'rm -f .env.secrets'
        }
        // failure { slackSend(...) / emailext(...) }  <- add notifications here
        cleanup { cleanWs() }   
    }
}
